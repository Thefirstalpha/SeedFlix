import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Loader2, RefreshCw, Unlink } from 'lucide-react';
import { toast } from 'sonner';
import type {
  TrackerAccountStatus,
  TrackerDeviceAuthResponse,
  TrackerProviderId,
} from '../../../../common/trackers';
import { useI18n } from '../../i18n/LanguageProvider';
import {
  connectTrackerWithToken,
  disconnectTracker,
  getTrackerStatuses,
  getTrackerWatched,
  importTrackerWatchlist,
  pollTrackerDeviceAuth,
  saveTrackerCredentials,
  startTrackerDeviceAuth,
} from '../../services/trackerService';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';

interface ProviderMeta {
  id: TrackerProviderId;
  title: string;
  portalUrl: string;
  portalLabel: string;
  requiresSecret: boolean;
  supportsPersonalKey?: boolean;
  accentClass: string;
}

const PROVIDERS_META: ProviderMeta[] = [
  {
    id: 'trakt',
    title: 'Trakt.tv',
    portalUrl: 'https://trakt.tv/oauth/applications',
    portalLabel: 'trakt.tv/oauth/applications',
    requiresSecret: true,
    accentClass: 'border-red-500/30 bg-red-950/10',
  },
  {
    id: 'simkl',
    title: 'Simkl',
    portalUrl: 'https://simkl.com/settings/developer/',
    portalLabel: 'simkl.com/settings/developer',
    requiresSecret: false,
    accentClass: 'border-cyan-500/30 bg-cyan-950/10',
  },
  {
    id: 'betaseries',
    title: 'BetaSeries',
    portalUrl: 'https://www.betaseries.com/api/',
    portalLabel: 'betaseries.com/api',
    requiresSecret: true,
    accentClass: 'border-amber-500/30 bg-amber-950/10',
  },
  {
    id: 'refract',
    title: 'Refract',
    portalUrl: 'https://getrefract.app/developers',
    portalLabel: 'getrefract.app/developers',
    requiresSecret: false,
    supportsPersonalKey: true,
    accentClass: 'border-violet-500/30 bg-violet-950/10',
  },
];

function getTrackerBadgeLabel(
  isConnected: boolean,
  username: string | null | undefined,
  t: (key: string) => string,
): string {
  if (!isConnected) return t('settings.trackers.disconnectedBadge');
  return username ? `@${username}` : t('settings.trackers.connected');
}

export function SettingTrackerSync() {
  const { t } = useI18n();
  const [statuses, setStatuses] = useState<TrackerAccountStatus[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [credentialsDraft, setCredentialsDraft] = useState<
    Record<TrackerProviderId, { clientId: string; clientSecret: string; personalKey?: string }>
  >({
    trakt: { clientId: '', clientSecret: '' },
    simkl: { clientId: '', clientSecret: '' },
    betaseries: { clientId: '', clientSecret: '' },
    refract: { clientId: '', clientSecret: '', personalKey: '' },
  });
  const [connectingTokenProvider, setConnectingTokenProvider] =
    useState<TrackerProviderId | null>(null);
  const [savingProvider, setSavingProvider] = useState<TrackerProviderId | null>(null);
  const [activeAuth, setActiveAuth] = useState<TrackerDeviceAuthResponse | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [importingProvider, setImportingProvider] = useState<TrackerProviderId | null>(null);
  const [importAutoGrab, setImportAutoGrab] = useState(false);
  const [syncingWatched, setSyncingWatched] = useState(false);

  const pollTimerRef = useRef<number | null>(null);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadStatuses = useCallback(async () => {
    try {
      const data = await getTrackerStatuses();
      setStatuses(data);
    } catch (error) {
      console.error('Failed to load tracker statuses:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatuses();
    return () => clearPollTimer();
  }, [loadStatuses, clearPollTimer]);

  const handleSaveCredentials = async (provider: TrackerProviderId) => {
    const draft = credentialsDraft[provider];
    if (!draft.clientId.trim()) {
      toast.error(t('settings.trackers.clientIdRequired'));
      return;
    }
    setSavingProvider(provider);
    try {
      await saveTrackerCredentials(provider, draft.clientId, draft.clientSecret);
      toast.success(t('settings.trackers.credentialsSaved'));
      await loadStatuses();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.messages.configFailed'));
    } finally {
      setSavingProvider(null);
    }
  };

  const handleConnectWithPersonalKey = async (provider: TrackerProviderId) => {
    const token = credentialsDraft[provider]?.personalKey?.trim() || '';
    if (!token) {
      toast.error(t('settings.trackers.personalKeyRequired'));
      return;
    }
    setConnectingTokenProvider(provider);
    try {
      const result = await connectTrackerWithToken(provider, token);
      toast.success(
        t('settings.trackers.connectedSuccess', {
          provider,
          username: result.username || '',
        }),
      );
      setCredentialsDraft((prev) => ({
        ...prev,
        [provider]: { ...prev[provider], personalKey: '' },
      }));
      await loadStatuses();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.messages.configFailed'));
    } finally {
      setConnectingTokenProvider(null);
    }
  };

  const schedulePoll = useCallback(
    (auth: TrackerDeviceAuthResponse, delaySeconds: number) => {
      clearPollTimer();
      pollTimerRef.current = window.setTimeout(async () => {
        try {
          const result = await pollTrackerDeviceAuth(auth.provider, auth.deviceCode);
          if (result.status === 'authorized') {
            setActiveAuth(null);
            toast.success(
              t('settings.trackers.connectedSuccess', {
                provider: auth.provider,
                username: result.username || '',
              }),
            );
            await loadStatuses();
            return;
          }
          if (result.status === 'expired' || result.status === 'denied') {
            setActiveAuth(null);
            toast.error(t('settings.trackers.authExpired'));
            return;
          }
          const nextDelay = result.status === 'slow_down' ? delaySeconds + 5 : delaySeconds;
          schedulePoll(auth, nextDelay);
        } catch {
          schedulePoll(auth, delaySeconds);
        }
      }, delaySeconds * 1000);
    },
    [clearPollTimer, loadStatuses, t],
  );

  const handleStartAuth = async (provider: TrackerProviderId) => {
    clearPollTimer();
    try {
      const auth = await startTrackerDeviceAuth(provider);
      setActiveAuth(auth);
      setCopiedCode(false);
      schedulePoll(auth, Math.max(3, auth.interval || 5));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.messages.configFailed'));
    }
  };

  const handleCancelAuth = () => {
    clearPollTimer();
    setActiveAuth(null);
  };

  const handleDisconnect = async (provider: TrackerProviderId) => {
    try {
      await disconnectTracker(provider);
      toast.info(t('settings.trackers.disconnected'));
      await loadStatuses();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.messages.configFailed'));
    }
  };

  const handleImportWatchlist = async (provider: TrackerProviderId) => {
    setImportingProvider(provider);
    try {
      const result = await importTrackerWatchlist(provider, importAutoGrab);
      toast.success(
        t('settings.trackers.importSuccess', {
          imported: String(result.imported),
          skipped: String(result.skipped),
        }),
      );
      await loadStatuses();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.trackers.importFailed'));
    } finally {
      setImportingProvider(null);
    }
  };

  const handleSyncWatched = async () => {
    setSyncingWatched(true);
    try {
      const watched = await getTrackerWatched(true);
      toast.success(
        t('settings.trackers.watchedSynced', {
          movies: String(watched.movies.length),
          series: String(watched.series.length),
        }),
      );
    } catch {
      toast.error(t('settings.trackers.watchedSyncFailed'));
    } finally {
      setSyncingWatched(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard API might be unavailable on non-HTTPS origins
    }
  };

  return (
    <div className="space-y-6">
      <Card className="border-white/10 bg-white/5 text-white">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <CardTitle className="text-white">{t('settings.trackers.title')}</CardTitle>
            <CardDescription className="text-white/60">
              {t('settings.trackers.description')}
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleSyncWatched()}
            disabled={syncingWatched || !statuses.some((s) => s.connected)}
            className="border-white/15 bg-white/5 text-white hover:bg-white/10 gap-2 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${syncingWatched ? 'animate-spin' : ''}`} />
            {t('settings.trackers.syncWatched')}
          </Button>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 px-4 py-3 gap-4">
            <div>
              <p className="font-medium text-white text-sm">
                {t('settings.trackers.importAutoGrabLabel')}
              </p>
              <p className="text-xs text-white/55">{t('settings.trackers.importAutoGrabHelp')}</p>
            </div>
            <Switch
              checked={importAutoGrab}
              onCheckedChange={(checked) => setImportAutoGrab(Boolean(checked))}
            />
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex items-center justify-center py-10 text-white/60 gap-2">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {PROVIDERS_META.map((meta) => {
            const status = statuses.find((s) => s.provider === meta.id);
            const isConnected = Boolean(status?.connected);
            const isConfigured = Boolean(status?.configured);
            const isAuthenticating = activeAuth?.provider === meta.id;
            const draft = credentialsDraft[meta.id];

            return (
              <Card key={meta.id} className={`${meta.accentClass} text-white flex flex-col`}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-lg text-white">{meta.title}</CardTitle>
                    <Badge
                      variant="secondary"
                      className={
                        isConnected
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                          : 'bg-white/10 text-white/60 border-white/10'
                      }
                    >
                      {getTrackerBadgeLabel(isConnected, status?.username, t)}
                    </Badge>
                  </div>
                  <CardDescription className="text-white/60 text-xs">
                    {t('settings.trackers.createAppHint')}{' '}
                    <a
                      href={meta.portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-300 hover:text-blue-200 underline inline-flex items-center gap-1"
                    >
                      {meta.portalLabel}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-4 flex-1 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor={`${meta.id}-client-id`} className="text-xs text-white/75">
                        Client ID / API Key
                      </Label>
                      <Input
                        id={`${meta.id}-client-id`}
                        type="text"
                        placeholder={isConfigured ? '••••••••••••••••' : 'Client ID'}
                        value={draft.clientId}
                        onChange={(e) =>
                          setCredentialsDraft((prev) => ({
                            ...prev,
                            [meta.id]: { ...prev[meta.id], clientId: e.target.value },
                          }))
                        }
                        className="bg-slate-900/80 border-white/10 text-white h-9 text-sm"
                      />
                    </div>

                    {meta.requiresSecret && (
                      <div className="space-y-1.5">
                        <Label
                          htmlFor={`${meta.id}-client-secret`}
                          className="text-xs text-white/75"
                        >
                          Client Secret
                        </Label>
                        <Input
                          id={`${meta.id}-client-secret`}
                          type="password"
                          placeholder={isConfigured ? '••••••••••••••••' : 'Client Secret'}
                          value={draft.clientSecret}
                          onChange={(e) =>
                            setCredentialsDraft((prev) => ({
                              ...prev,
                              [meta.id]: { ...prev[meta.id], clientSecret: e.target.value },
                            }))
                          }
                          className="bg-slate-900/80 border-white/10 text-white h-9 text-sm"
                        />
                      </div>
                    )}

                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={savingProvider === meta.id}
                      onClick={() => void handleSaveCredentials(meta.id)}
                      className="w-full bg-white/10 hover:bg-white/20 text-white border border-white/10"
                    >
                      {savingProvider === meta.id
                        ? t('common.saving')
                        : t('settings.trackers.saveKeys')}
                    </Button>

                    {meta.supportsPersonalKey && !isConnected && (
                      <div className="pt-2 border-t border-white/10 space-y-2">
                        <Label
                          htmlFor={`${meta.id}-personal-key`}
                          className="text-xs text-white/75"
                        >
                          {t('settings.trackers.personalKeyLabel')}
                        </Label>
                        <div className="flex gap-2">
                          <Input
                            id={`${meta.id}-personal-key`}
                            type="password"
                            placeholder="rfk_..."
                            value={draft.personalKey || ''}
                            onChange={(e) =>
                              setCredentialsDraft((prev) => ({
                                ...prev,
                                [meta.id]: { ...prev[meta.id], personalKey: e.target.value },
                              }))
                            }
                            className="bg-slate-900/80 border-white/10 text-white h-9 text-sm"
                          />
                          <Button
                            type="button"
                            size="sm"
                            disabled={connectingTokenProvider === meta.id}
                            onClick={() => void handleConnectWithPersonalKey(meta.id)}
                            className="bg-violet-600 hover:bg-violet-700 text-white shrink-0"
                          >
                            {connectingTokenProvider === meta.id
                              ? t('common.loading')
                              : t('settings.trackers.connectWithKey')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>

                  {isAuthenticating && activeAuth && (
                    <div className="rounded-xl border border-purple-500/40 bg-purple-950/40 p-3 space-y-2.5 text-center">
                      <p className="text-xs text-purple-200">{t('settings.trackers.enterCodeHint')}</p>
                      <div className="flex items-center justify-center gap-2">
                        <code className="px-3 py-1.5 rounded-lg bg-black/50 text-lg font-mono font-bold tracking-widest text-white border border-white/15">
                          {activeAuth.userCode}
                        </code>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => void handleCopyCode(activeAuth.userCode)}
                          className="text-white/70 hover:text-white"
                          aria-label="Copy code"
                        >
                          {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        </Button>
                      </div>
                      <a
                        href={activeAuth.verificationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-purple-300 hover:text-purple-100 underline"
                      >
                        {activeAuth.verificationUrl}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <div className="flex items-center justify-between pt-1">
                        <span className="inline-flex items-center gap-1.5 text-xs text-white/60">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {t('settings.trackers.waitingAuth')}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={handleCancelAuth}
                          className="h-7 text-xs text-white/60 hover:text-white"
                        >
                          {t('common.cancel')}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-white/10 space-y-2">
                    {!isConnected ? (
                      <Button
                        type="button"
                        disabled={!isConfigured || isAuthenticating}
                        onClick={() => void handleStartAuth(meta.id)}
                        className="w-full bg-purple-600 hover:bg-purple-700 text-white gap-2"
                      >
                        <Link2 className="w-4 h-4" />
                        {t('settings.trackers.connect')}
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          disabled={importingProvider === meta.id}
                          onClick={() => void handleImportWatchlist(meta.id)}
                          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
                        >
                          {importingProvider === meta.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <RefreshCw className="w-4 h-4" />
                          )}
                          {t('settings.trackers.importWatchlist')}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void handleDisconnect(meta.id)}
                          className="w-full border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-200 gap-2"
                        >
                          <Unlink className="w-4 h-4" />
                          {t('settings.trackers.disconnect')}
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

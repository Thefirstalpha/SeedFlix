import { Check, KeyRound, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { useI18n } from '../../i18n/LanguageProvider';
import {
  deletePasskey,
  getPasskeyRegistrationOptions,
  listPasskeys,
  renamePasskey,
  verifyPasskeyRegistration,
  type PasskeyCredentialSummary,
} from '../../services/authService';
import {
  getPasskeyCapabilities,
  parseCreationOptions,
  serializeCredential,
  signalAllAcceptedCredentialsSafe,
  signalUnknownCredentialSafe,
} from '../../utils/webauthn';

function formatSqliteDate(value: string | null, locale: string): string | null {
  if (!value) return null;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

export function SettingPasskeys() {
  const { t, language } = useI18n();
  const [credentials, setCredentials] = useState<PasskeyCredentialSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSupported, setIsSupported] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [newPasskeyName, setNewPasskeyName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPasskeys = useCallback(async (syncSignals = false) => {
    try {
      const data = await listPasskeys();
      setCredentials(data.credentials);
      if (syncSignals) {
        await signalAllAcceptedCredentialsSafe(
          data.rpId,
          data.userId,
          data.credentials.map((c) => c.id),
        );
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : t('settings.passkeys.failed'));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const capabilities = await getPasskeyCapabilities();
      if (active) {
        setIsSupported(capabilities.supported);
      }
      await loadPasskeys(true);
    })();
    return () => {
      active = false;
    };
  }, [loadPasskeys]);

  const handleRegister = async () => {
    setError(null);
    setMessage(null);
    setIsRegistering(true);

    let publicKey: PublicKeyCredentialCreationOptions;
    let credential: Credential | null;

    try {
      const optionsJson = await getPasskeyRegistrationOptions();
      publicKey = parseCreationOptions(optionsJson);
      credential = await navigator.credentials.create({ publicKey });
    } catch (err) {
      setIsRegistering(false);
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError' || err.name === 'AbortError') {
          return;
        }
        if (err.name === 'InvalidStateError') {
          setError(t('settings.passkeys.alreadyExists'));
          return;
        }
        if (err.name === 'SecurityError') {
          setError(t('settings.passkeys.securityError'));
          return;
        }
        setError(err.message);
      } else {
        setError(t('settings.passkeys.failed'));
      }
      return;
    }

    if (!credential) {
      setIsRegistering(false);
      return;
    }

    let encoded: Record<string, unknown> & { id: string };
    try {
      encoded = serializeCredential(credential);
    } catch (serializeErr) {
      setIsRegistering(false);
      setError(serializeErr instanceof Error ? serializeErr.message : t('settings.passkeys.failed'));
      return;
    }

    try {
      const result = await verifyPasskeyRegistration(
        encoded,
        newPasskeyName.trim() || undefined,
      );
      if (!result.ok) {
        await signalUnknownCredentialSafe(publicKey.rp.id, encoded.id);
        setError(result.error || t('settings.passkeys.failed'));
        return;
      }
      setNewPasskeyName('');
      setMessage(t('settings.passkeys.addedSuccess'));
      await loadPasskeys(false);
    } catch (verifyErr) {
      await signalUnknownCredentialSafe(publicKey.rp.id, encoded.id);
      setError(verifyErr instanceof Error ? verifyErr.message : t('settings.passkeys.failed'));
    } finally {
      setIsRegistering(false);
    }
  };

  const handleRename = async (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setError(null);
    setMessage(null);
    setBusyId(id);
    try {
      await renamePasskey(id, trimmed);
      setEditingId(null);
      setEditingName('');
      setMessage(t('settings.passkeys.renamedSuccess'));
      await loadPasskeys(false);
    } catch (renameErr) {
      setError(renameErr instanceof Error ? renameErr.message : t('settings.passkeys.failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setMessage(null);
    setBusyId(id);
    try {
      await deletePasskey(id);
      setMessage(t('settings.passkeys.deletedSuccess'));
      await loadPasskeys(true);
    } catch (deleteErr) {
      setError(deleteErr instanceof Error ? deleteErr.message : t('settings.passkeys.failed'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card className="border-cyan-500/30 bg-cyan-950/15 text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-cyan-200">
          <KeyRound className="w-5 h-5" />
          {t('settings.passkeys.title')}
        </CardTitle>
        <CardDescription className="text-cyan-100/70">
          {t('settings.passkeys.description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isSupported ? (
          <div className="flex flex-col sm:flex-row gap-3 max-w-xl">
            <Input
              value={newPasskeyName}
              onChange={(event) => setNewPasskeyName(event.target.value)}
              placeholder={t('settings.passkeys.namePlaceholder')}
              className="border-white/10 bg-slate-900 text-white"
              maxLength={80}
            />
            <Button
              type="button"
              onClick={() => void handleRegister()}
              disabled={isRegistering}
              className="bg-cyan-600 hover:bg-cyan-700 text-white shrink-0"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              {isRegistering ? t('settings.passkeys.adding') : t('settings.passkeys.add')}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-amber-200/80">{t('settings.passkeys.unsupported')}</p>
        )}

        {message && <p className="text-sm text-emerald-300">{message}</p>}
        {error && <p className="text-sm text-red-300">{error}</p>}

        {isLoading ? (
          <p className="text-sm text-white/50">{t('common.loading')}</p>
        ) : credentials.length === 0 ? (
          <p className="text-sm text-white/55">{t('settings.passkeys.empty')}</p>
        ) : (
          <div className="space-y-2.5">
            {credentials.map((cred) => {
              const isEditing = editingId === cred.id;
              const isBusy = busyId === cred.id;
              const createdLabel = formatSqliteDate(cred.createdAt, language);
              const lastUsedLabel = formatSqliteDate(cred.lastUsedAt, language);

              return (
                <div
                  key={cred.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                >
                  <div className="space-y-1 min-w-0">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <Input
                          value={editingName}
                          onChange={(event) => setEditingName(event.target.value)}
                          className="h-8 max-w-xs border-white/15 bg-slate-900 text-white text-sm"
                          maxLength={80}
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy || !editingName.trim()}
                          onClick={() => void handleRename(cred.id)}
                          className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingId(null);
                            setEditingName('');
                          }}
                          className="h-8 text-white/70 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-white truncate">{cred.name}</span>
                        <Badge
                          variant="outline"
                          className="border-cyan-400/30 text-cyan-200 text-xs"
                        >
                          {cred.backedUp || cred.deviceType === 'multiDevice'
                            ? t('settings.passkeys.synced')
                            : t('settings.passkeys.deviceBound')}
                        </Badge>
                      </div>
                    )}
                    <div className="text-xs text-white/55 flex flex-wrap gap-x-4 gap-y-1">
                      {createdLabel && (
                        <span>
                          {t('settings.passkeys.createdAt')}: {createdLabel}
                        </span>
                      )}
                      <span>
                        {t('settings.passkeys.lastUsedAt')}:{' '}
                        {lastUsedLabel || t('settings.passkeys.neverUsed')}
                      </span>
                    </div>
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingId(cred.id);
                          setEditingName(cred.name);
                        }}
                        className="text-white/70 hover:text-white hover:bg-white/10"
                      >
                        <Pencil className="w-3.5 h-3.5 mr-1" />
                        {t('settings.passkeys.rename')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => void handleDelete(cred.id)}
                        className="text-red-300 hover:text-red-200 hover:bg-red-500/15"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                        {t('settings.passkeys.delete')}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

import { Laptop, LogOut, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n/LanguageProvider';
import {
  listActiveSessions,
  revokeOtherSessions,
  revokeSession,
  type ActiveSession,
} from '../../services/authService';

function parseDeviceLabel(userAgent: string | null): { label: string; isMobile: boolean } {
  if (!userAgent) return { label: 'Navigateur inconnu', isMobile: false };
  const ua = userAgent.toLowerCase();

  let browser = 'Browser';
  if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('opr/') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('chrome/') || ua.includes('crios/')) browser = 'Chrome';
  else if (ua.includes('safari/')) browser = 'Safari';

  let os = '';
  let isMobile = false;
  if (ua.includes('iphone')) {
    os = 'iPhone';
    isMobile = true;
  } else if (ua.includes('ipad')) {
    os = 'iPad';
    isMobile = true;
  } else if (ua.includes('android')) {
    os = 'Android';
    isMobile = true;
  } else if (ua.includes('windows')) {
    os = 'Windows';
  } else if (ua.includes('mac os') || ua.includes('macintosh')) {
    os = 'macOS';
  } else if (ua.includes('linux')) {
    os = 'Linux';
  }

  return {
    label: os ? `${browser} · ${os}` : browser,
    isMobile,
  };
}

function formatDate(value: string | null, locale: string): string | null {
  if (!value) return null;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

export function SettingSessions() {
  const { t, language } = useI18n();
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      const data = await listActiveSessions();
      setSessions(data.sessions);
    } catch (loadErr) {
      setError(loadErr instanceof Error ? loadErr.message : t('settings.sessions.failed'));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRevoke = async (sessionId: string) => {
    setError(null);
    setMessage(null);
    setBusyId(sessionId);
    try {
      const result = await revokeSession(sessionId);
      if (result.loggedOut) {
        await refresh();
        void navigate('/login', { replace: true });
        return;
      }
      setMessage(t('settings.sessions.revokedSuccess'));
      await loadSessions();
    } catch (revokeErr) {
      setError(revokeErr instanceof Error ? revokeErr.message : t('settings.sessions.failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setError(null);
    setMessage(null);
    setIsRevokingOthers(true);
    try {
      await revokeOtherSessions();
      setMessage(t('settings.sessions.revokedOthersSuccess'));
      await loadSessions();
    } catch (revokeErr) {
      setError(revokeErr instanceof Error ? revokeErr.message : t('settings.sessions.failed'));
    } finally {
      setIsRevokingOthers(false);
    }
  };

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <Card className="border-indigo-500/30 bg-indigo-950/15 text-white">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <CardTitle className="text-indigo-200">{t('settings.sessions.title')}</CardTitle>
          <CardDescription className="text-indigo-100/70">
            {t('settings.sessions.description')}
          </CardDescription>
        </div>
        {otherSessionsCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRevokingOthers}
            onClick={() => void handleRevokeOthers()}
            className="border-red-400/30 bg-red-500/10 text-red-200 hover:bg-red-500/20 hover:text-red-100 shrink-0"
          >
            <LogOut className="w-3.5 h-3.5 mr-1.5" />
            {isRevokingOthers ? t('settings.sessions.revoking') : t('settings.sessions.revokeOthers')}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {message && <p className="text-sm text-emerald-300">{message}</p>}
        {error && <p className="text-sm text-red-300">{error}</p>}

        {isLoading ? (
          <p className="text-sm text-white/50">{t('common.loading')}</p>
        ) : sessions.length === 0 ? (
          <p className="text-sm text-white/55">{t('settings.sessions.empty')}</p>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((session) => {
              const { label, isMobile } = parseDeviceLabel(session.userAgent);
              const lastActiveLabel = formatDate(session.lastUsedAt || session.createdAt, language);
              const expiresLabel = formatDate(session.expiresAt, language);
              const DeviceIcon = isMobile ? Smartphone : Laptop;

              return (
                <div
                  key={session.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <DeviceIcon className="w-5 h-5 text-indigo-300 mt-0.5 shrink-0" />
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-white">{label}</span>
                        {session.isCurrent && (
                          <Badge className="bg-emerald-600/80 text-white text-xs">
                            {t('settings.sessions.current')}
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className="border-indigo-400/30 text-indigo-200 text-xs"
                        >
                          {session.rememberMe
                            ? t('settings.sessions.longSession')
                            : t('settings.sessions.shortSession')}
                        </Badge>
                      </div>
                      <div className="text-xs text-white/55 flex flex-wrap gap-x-4 gap-y-1">
                        {lastActiveLabel && (
                          <span>
                            {t('settings.sessions.lastActive')}: {lastActiveLabel}
                          </span>
                        )}
                        {expiresLabel && (
                          <span>
                            {t('settings.sessions.expiresAt')}: {expiresLabel}
                          </span>
                        )}
                        {session.ipAddress && <span>IP: {session.ipAddress}</span>}
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busyId === session.id}
                    onClick={() => void handleRevoke(session.id)}
                    className="text-red-300 hover:text-red-200 hover:bg-red-500/15 shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5 mr-1.5" />
                    {busyId === session.id
                      ? t('settings.sessions.revoking')
                      : t('settings.sessions.revoke')}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

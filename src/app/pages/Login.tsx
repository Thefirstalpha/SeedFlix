import { KeyRound, LockKeyhole, User } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Checkbox } from '../components/ui/checkbox';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n/LanguageProvider';
import { getPasskeyLoginOptions, verifyPasskeyLogin } from '../services/authService';
import {
  getPasskeyCapabilities,
  parseRequestOptions,
  serializeCredential,
  signalUnknownCredentialSafe,
} from '../utils/webauthn';

export function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const { user, isAuthenticated, isLoading, login, setAuthenticatedUser } = useAuth();
  const hasPendingSetup = user?.flags?.mustSetup;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPasskeySubmitting, setIsPasskeySubmitting] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);

  const rememberMeRef = useRef(rememberMe);
  rememberMeRef.current = rememberMe;

  const autofillAbortRef = useRef<AbortController | null>(null);

  const completeNavigation = useCallback(
    (loggedInUser: typeof user, isDefaultAdmin = false) => {
      const nextFrom = (location.state as { from?: string } | null)?.from || '/';
      const mustOpenSetup = Boolean(loggedInUser?.flags?.mustSetup) || isDefaultAdmin;
      if (mustOpenSetup) {
        void navigate('/setup', {
          replace: true,
          state: { from: nextFrom, forced: true },
        });
        return;
      }
      void navigate(nextFrom, { replace: true });
    },
    [location.state, navigate],
  );

  const startConditionalAutofill = useCallback(async () => {
    const capabilities = await getPasskeyCapabilities();
    setPasskeySupported(capabilities.supported);
    if (!capabilities.conditionalGet) {
      return;
    }

    autofillAbortRef.current?.abort();
    const controller = new AbortController();
    autofillAbortRef.current = controller;

    try {
      const optionsJson = await getPasskeyLoginOptions();
      if (controller.signal.aborted) return;

      const publicKey = parseRequestOptions(optionsJson);
      const credential = await navigator.credentials.get({
        publicKey,
        signal: controller.signal,
        mediation: 'conditional',
      } as CredentialRequestOptions);

      if (!credential || controller.signal.aborted) return;

      setError(null);
      setIsPasskeySubmitting(true);
      try {
        const encoded = serializeCredential(credential);
        const result = await verifyPasskeyLogin(encoded, rememberMeRef.current);
        if (!result.ok) {
          if (result.status === 404) {
            await signalUnknownCredentialSafe(publicKey.rpId, encoded.id);
            setError(t('login.passkeyNotFound'));
          } else {
            setError(result.error || t('login.passkeyFailed'));
          }
          return;
        }
        if (result.user) {
          setAuthenticatedUser(result.user);
          completeNavigation(result.user);
        }
      } finally {
        setIsPasskeySubmitting(false);
      }
    } catch (err) {
      if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        return;
      }
      // Conditional UI is progressive enhancement; ignore unexpected background failures
    }
  }, [completeNavigation, setAuthenticatedUser, t]);

  useEffect(() => {
    if (isLoading || isAuthenticated) return;
    void startConditionalAutofill();
    return () => {
      autofillAbortRef.current?.abort();
    };
  }, [isAuthenticated, isLoading, startConditionalAutofill]);

  if (!isLoading && isAuthenticated) {
    if (hasPendingSetup) {
      return (
        <Navigate
          to="/setup"
          replace
          state={{ from: (location.state as { from?: string } | null)?.from || '/', forced: true }}
        />
      );
    }
    const nextPath = (location.state as { from?: string } | null)?.from || '/';
    return <Navigate to={nextPath} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const response = await login(username, password, rememberMe);
      completeNavigation(response.user || null, username === 'admin' && password === 'admin');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : t('login.failed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setError(null);
    setIsPasskeySubmitting(true);
    autofillAbortRef.current?.abort();
    const controller = new AbortController();
    autofillAbortRef.current = controller;

    let publicKey: PublicKeyCredentialRequestOptions;
    let credential: Credential | null;

    try {
      const optionsJson = await getPasskeyLoginOptions();
      publicKey = parseRequestOptions(optionsJson);
      credential = await navigator.credentials.get({
        publicKey,
        signal: controller.signal,
      });
    } catch (err) {
      setIsPasskeySubmitting(false);
      if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        void startConditionalAutofill();
        return;
      }
      setError(err instanceof Error ? err.message : t('login.passkeyFailed'));
      void startConditionalAutofill();
      return;
    }

    if (!credential) {
      setIsPasskeySubmitting(false);
      void startConditionalAutofill();
      return;
    }

    try {
      const encoded = serializeCredential(credential);
      const result = await verifyPasskeyLogin(encoded, rememberMe);
      if (!result.ok) {
        if (result.status === 404) {
          await signalUnknownCredentialSafe(publicKey.rpId, encoded.id);
          setError(t('login.passkeyNotFound'));
        } else {
          setError(result.error || t('login.passkeyFailed'));
        }
        return;
      }
      if (result.user) {
        setAuthenticatedUser(result.user);
        completeNavigation(result.user);
      }
    } catch (verifyErr) {
      setError(verifyErr instanceof Error ? verifyErr.message : t('login.passkeyFailed'));
    } finally {
      setIsPasskeySubmitting(false);
    }
  };

  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center px-4">
      <div className="mb-8 flex items-center gap-3">
        <img src="/favicon.svg" alt={t('common.appName')} className="h-12 w-12 rounded-sm" />
        <h1 className="text-4xl font-black text-white tracking-tighter">{t('common.appName')}</h1>
      </div>
      <Card className="w-full max-w-md border-white/10 bg-white/5 text-white backdrop-blur-sm">
        <CardHeader>
          <CardTitle id="login-card-title" className="text-2xl">
            {t('login.title')}
          </CardTitle>
          <CardDescription className="text-white/60">{t('login.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="username">{t('login.username')}</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 w-4 h-4 -translate-y-1/2 text-white/40" />
                <Input
                  id="username"
                  name="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username webauthn"
                  autoFocus
                  aria-describedby="login-card-title"
                  className="pl-10 bg-slate-900 border-white/10 text-white"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">{t('login.password')}</Label>
              <div className="relative">
                <LockKeyhole className="absolute left-3 top-1/2 w-4 h-4 -translate-y-1/2 text-white/40" />
                <Input
                  id="password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  className="pl-10 bg-slate-900 border-white/10 text-white"
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <Checkbox
                id="remember-me"
                checked={rememberMe}
                onCheckedChange={(checked) => setRememberMe(checked === true)}
                className="border-white/30 data-[state=checked]:bg-cyan-600 data-[state=checked]:border-cyan-600"
              />
              <Label htmlFor="remember-me" className="text-sm font-normal text-white/80 cursor-pointer">
                {t('login.rememberMe')}
              </Label>
            </div>

            {error && <p className="text-sm text-red-300">{error}</p>}

            <Button
              type="submit"
              disabled={isSubmitting || isPasskeySubmitting}
              className="w-full bg-cyan-600 hover:bg-cyan-700 text-white"
            >
              {isSubmitting ? t('login.submitting') : t('login.submit')}
            </Button>
          </form>

          {passkeySupported && (
            <div className="mt-4 space-y-4">
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-white/10" />
                <span className="mx-3 shrink-0 text-xs uppercase text-white/40">
                  {t('login.or')}
                </span>
                <div className="flex-grow border-t border-white/10" />
              </div>

              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting || isPasskeySubmitting}
                onClick={() => void handlePasskeyLogin()}
                className="w-full border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              >
                <KeyRound className="w-4 h-4 mr-2" />
                {isPasskeySubmitting ? t('login.passkeySubmitting') : t('login.passkeyButton')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

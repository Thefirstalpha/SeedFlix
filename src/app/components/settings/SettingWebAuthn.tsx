import { ShieldCheck } from 'lucide-react';
import { type SubmitEvent, useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { useI18n } from '../../i18n/LanguageProvider';
import {
  getWebAuthnSettings,
  updateWebAuthnSettings,
  type WebAuthnAdminSettings,
} from '../../services/settingService';

export function SettingWebAuthn() {
  const { t } = useI18n();
  const [rpId, setRpId] = useState('');
  const [origin, setOrigin] = useState('');
  const [meta, setMeta] = useState<Pick<
    WebAuthnAdminSettings,
    'detectedRpId' | 'detectedOrigin' | 'envRpId' | 'envOrigin'
  > | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getWebAuthnSettings()
      .then((data) => {
        setRpId(data.rpId);
        setOrigin(data.origin);
        setMeta({
          detectedRpId: data.detectedRpId,
          detectedOrigin: data.detectedOrigin,
          envRpId: data.envRpId,
          envOrigin: data.envOrigin,
        });
      })
      .catch((loadErr) => {
        setError(loadErr instanceof Error ? loadErr.message : t('settings.webauthn.failed'));
      });
  }, [t]);

  const handleSave = async (event: SubmitEvent) => {
    event.preventDefault();
    setMessage(null);
    setError(null);
    setIsSaving(true);
    try {
      const saved = await updateWebAuthnSettings({ rpId, origin });
      setRpId(saved.rpId);
      setOrigin(saved.origin);
      setMessage(t('settings.webauthn.saved'));
    } catch (saveErr) {
      setError(saveErr instanceof Error ? saveErr.message : t('settings.webauthn.failed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="border-cyan-500/30 bg-cyan-950/15 text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-cyan-200">
          <ShieldCheck className="w-5 h-5" />
          {t('settings.webauthn.title')}
        </CardTitle>
        <CardDescription className="text-cyan-100/70">
          {t('settings.webauthn.description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4 max-w-lg">
          <div className="space-y-2">
            <Label htmlFor="webauthn-rp-id">{t('settings.webauthn.rpIdLabel')}</Label>
            <Input
              id="webauthn-rp-id"
              value={rpId}
              onChange={(event) => setRpId(event.target.value)}
              placeholder={meta?.envRpId || meta?.detectedRpId || 'seedflix.example.com'}
              className="bg-slate-900 border-white/10 text-white"
            />
            {meta && (
              <p className="text-xs text-white/55">
                {t('settings.webauthn.detected')}:{' '}
                <code className="text-cyan-200">{meta.envRpId || meta.detectedRpId}</code>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="webauthn-origin">{t('settings.webauthn.originLabel')}</Label>
            <Input
              id="webauthn-origin"
              value={origin}
              onChange={(event) => setOrigin(event.target.value)}
              placeholder={meta?.envOrigin || meta?.detectedOrigin || 'https://seedflix.example.com'}
              className="bg-slate-900 border-white/10 text-white"
            />
            {meta && (
              <p className="text-xs text-white/55">
                {t('settings.webauthn.detected')}:{' '}
                <code className="text-cyan-200">{meta.envOrigin || meta.detectedOrigin}</code>
              </p>
            )}
          </div>

          <p className="text-xs text-white/50">{t('settings.webauthn.autoHint')}</p>

          {message && <p className="text-sm text-emerald-300">{message}</p>}
          {error && <p className="text-sm text-red-300">{error}</p>}

          <Button
            type="submit"
            disabled={isSaving}
            className="bg-cyan-600 hover:bg-cyan-700 text-white"
          >
            {isSaving ? t('common.saving') : t('settings.webauthn.save')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

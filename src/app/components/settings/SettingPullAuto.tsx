import { Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { useI18n } from "../../i18n/LanguageProvider";
import { getPullAutoStatus, PullAutoStatus, updatePullAuto } from "../../services/settingService";
import { Switch } from "../ui/switch";
import { Label } from "../ui/label";

const INTERVAL_OPTIONS = [1, 5, 10, 15, 30, 60];

export function SettingPullAuto() {
    const { t, language } = useI18n();
    const locale = language === 'fr' ? 'fr-FR' : 'en-US';
    const [status, setStatus] = useState<PullAutoStatus>({
        pullAuto: false,
        active: false,
        intervalMinutes: 5,
        lastRunAt: null,
        nextRunAt: null,
    });
    const [pullAutoMessage, setPullAutoMessage] = useState<string | null>(null);
    const [pullAutoError, setPullAutoError] = useState<string | null>(null);
    const [isPullAutoSaving, setIsPullAutoSaving] = useState(false);

    const saveConfig = async (nextPullAuto: boolean, nextInterval: number) => {
        setPullAutoMessage(null);
        setPullAutoError(null);
        setIsPullAutoSaving(true);

        try {
            const updated = await updatePullAuto(nextPullAuto, nextInterval);
            setPullAutoMessage(t('settings.pullAuto.saved'));
            setStatus(updated);
        } catch (error) {
            console.error('Erreur lors de la mise à jour de Pull Auto :', error);
            setPullAutoError(t('settings.pullAuto.failed'));
        } finally {
            setIsPullAutoSaving(false);
        }
    };

    useEffect(() => {
        getPullAutoStatus()
            .then(setStatus)
            .catch((error) => {
                console.error('Erreur lors de la récupération de Pull Auto :', error);
                setPullAutoError(t('settings.pullAuto.failed'));
            });
    }, [t]);

    const formatTimestamp = (iso: string | null) => {
        if (!iso) return null;
        return new Date(iso).toLocaleTimeString(locale, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });
    };

    return (
        <Card className="border-blue-500/30 bg-blue-950/15 text-white">
            <CardHeader>
                <CardTitle className="text-blue-200">{t('settings.pullAuto.title')}</CardTitle>
                <CardDescription className="text-blue-100/70">
                    {t('settings.pullAuto.description')}
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/10 px-4 py-3 gap-4">
                    <div>
                        <p className="font-medium text-white">{t('settings.pullAuto.toggleLabel')}</p>
                        <p className="text-sm text-white/55">{t('settings.pullAuto.toggleHelp')}</p>
                    </div>
                    <Switch
                        checked={status.pullAuto}
                        onCheckedChange={(checked) =>
                            void saveConfig(Boolean(checked), status.intervalMinutes)
                        }
                        disabled={isPullAutoSaving}
                    />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between rounded-xl border border-white/10 bg-black/10 px-4 py-3 gap-3">
                    <Label htmlFor="pull-auto-interval" className="text-white font-medium">
                        {t('settings.pullAuto.intervalLabel')}
                    </Label>
                    <select
                        id="pull-auto-interval"
                        value={status.intervalMinutes}
                        disabled={isPullAutoSaving}
                        onChange={(e) => void saveConfig(status.pullAuto, Number(e.target.value))}
                        className="rounded-md border border-white/15 bg-slate-900 px-3 py-1.5 text-sm text-white"
                    >
                        {INTERVAL_OPTIONS.map((min) => (
                            <option key={min} value={min}>
                                {t('settings.pullAuto.intervalMinutes', { count: min })}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-white/10 bg-black/10 px-4 py-3 text-sm">
                    <div className="flex items-center gap-2 text-white/75">
                        <Clock className="w-4 h-4 text-blue-300 shrink-0" />
                        <div>
                            <span className="text-white/50 block text-xs">
                                {t('settings.pullAuto.lastRun')}
                            </span>
                            <span>
                                {formatTimestamp(status.lastRunAt) ?? t('settings.pullAuto.neverRun')}
                            </span>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 text-white/75">
                        <Clock className="w-4 h-4 text-emerald-300 shrink-0" />
                        <div>
                            <span className="text-white/50 block text-xs">
                                {t('settings.pullAuto.nextRun')}
                            </span>
                            <span>
                                {status.pullAuto && status.nextRunAt
                                    ? formatTimestamp(status.nextRunAt)
                                    : t('settings.pullAuto.paused')}
                            </span>
                        </div>
                    </div>
                </div>

                {pullAutoMessage && <p className="text-sm text-emerald-300">{pullAutoMessage}</p>}
                {pullAutoError && <p className="text-sm text-red-300">{pullAutoError}</p>}
            </CardContent>
        </Card>
    );
}

import { ArrowDown, ArrowUp, Database, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { SubmitEvent, useCallback, useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { useI18n } from "../../i18n/LanguageProvider";
import type { AvailabilityStatsResponse } from "../../../../common/indexer";
import { IndexerSettings } from "../../../../common/settings";
import { clearAvailabilityCache, getAvailabilityStats } from "../../services/availabilityService";
import { configureIndexer } from "../../services/settingService";


const QUALITY_OPTIONS = ['2160p', '1080p', '720p', '480p'];
const LANGUAGE_OPTIONS = ['VO', 'VFF', 'VF2', 'VFQ', 'VOSTFR', 'MULTI'];

export function SettingIndexer({ setup, onComplete }: Readonly<{ setup: boolean; onComplete?: (() => void) }>) {
    const { t, language } = useI18n();
    const isFr = language === 'fr';
    const [indexerUrl, setIndexerUrl] = useState('');
    const [indexerToken, setIndexerToken] = useState('');
    const [hasExistingToken, setHasExistingToken] = useState(false);
    const [indexerQualities, setIndexerQualities] = useState<string[]>(['all']);
    const [indexerLanguages, setIndexerLanguages] = useState<string[]>(['all']);
    const [indexerAutoDownload, setIndexerAutoDownload] = useState(false);
    const [isAdvancedMode, setIsAdvancedMode] = useState(false);
    const [minSeeders, setMinSeeders] = useState('');
    const [minSizeMb, setMinSizeMb] = useState('');
    const [maxSizeMb, setMaxSizeMb] = useState('');
    const [excludedKeywordsInput, setExcludedKeywordsInput] = useState('');
    const [prefetchEnabled, setPrefetchEnabled] = useState(false);
    const [prefetchIntervalSeconds, setPrefetchIntervalSeconds] = useState('60');
    const [prefetchDailyLimit, setPrefetchDailyLimit] = useState('100');
    const [prefetchMediaTypes, setPrefetchMediaTypes] = useState<Array<'movie' | 'series'>>([
        'movie',
        'series',
    ]);
    const [prefetchSearchKeywords, setPrefetchSearchKeywords] = useState<string[]>([]);
    const [prefetchKeywordInput, setPrefetchKeywordInput] = useState('');
    const [availabilityStats, setAvailabilityStats] = useState<AvailabilityStatsResponse | null>(null);
    const [isClearingCache, setIsClearingCache] = useState(false);
    const [indexerMessage, setIndexerMessage] = useState<string | null>(null);
    const [indexerError, setIndexerError] = useState<string | null>(null);
    const [isIndexerSaving, setIsIndexerSaving] = useState(false);

    const refreshStats = useCallback(async () => {
        if (setup) return;
        try {
            const stats = await getAvailabilityStats();
            setAvailabilityStats(stats);
        } catch {
            // ignore
        }
    }, [setup]);


    const handleIndexerSave = async (event: SubmitEvent) => {
        event.preventDefault();
        setIndexerError(null);
        setIsIndexerSaving(true);
        setIndexerMessage(null);


        const parseOptionalNumber = (val: string) => {
            const num = Number(val.trim());
            return val.trim() !== '' && Number.isFinite(num) && num > 0 ? num : null;
        };

        const indexerSettings: IndexerSettings = {
            url: indexerUrl,
            token: indexerToken,
            qualities: indexerQualities,
            languages: indexerLanguages,
            autoDownload: indexerAutoDownload,
            minSeeders: parseOptionalNumber(minSeeders),
            minSizeMb: parseOptionalNumber(minSizeMb),
            maxSizeMb: parseOptionalNumber(maxSizeMb),
            excludedKeywords: excludedKeywordsInput
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean),
            prefetchEnabled,
            prefetchIntervalSeconds: parseOptionalNumber(prefetchIntervalSeconds),
            prefetchDailyLimit: parseOptionalNumber(prefetchDailyLimit),
            prefetchMediaTypes,
            prefetchSearchKeywords,
        };
        try {
            await configureIndexer(indexerSettings);
            setIndexerMessage(t('settings.messages.configurationSaved'));
            if (indexerToken) {
                setHasExistingToken(true);
                setIndexerToken('');
            }
            void refreshStats();
            onComplete?.();
        } catch (submitError) {
            setIndexerError(
                submitError instanceof Error
                    ? t('settings.messages.configurationFailed', { reason: submitError.message })
                    : t('settings.messages.savedButTestFailed')
            );
        } finally {
            setIsIndexerSaving(false);
        }
    };



    useEffect(() => {
        void fetch(`/api/indexer/configure`, {
            method: 'GET',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
        }).then(async (response) => {
            if (response.ok) {
                const data = await response.json();
                setIndexerUrl(data.url || '');
                setIndexerToken('');
                setHasExistingToken(Boolean(data.hasToken || data.token));
                setIndexerQualities(data.qualities || ['all']);
                setIndexerLanguages(data.languages || ['all']);
                setIndexerAutoDownload(Boolean(data.autoDownload));
                setMinSeeders(data.minSeeders ? String(data.minSeeders) : '');
                setMinSizeMb(data.minSizeMb ? String(data.minSizeMb) : '');
                setMaxSizeMb(data.maxSizeMb ? String(data.maxSizeMb) : '');
                setExcludedKeywordsInput(
                    Array.isArray(data.excludedKeywords) ? data.excludedKeywords.join(', ') : '',
                );
                setPrefetchEnabled(Boolean(data.prefetchEnabled));
                setPrefetchIntervalSeconds(
                    data.prefetchIntervalSeconds ? String(data.prefetchIntervalSeconds) : '60',
                );
                setPrefetchDailyLimit(
                    data.prefetchDailyLimit ? String(data.prefetchDailyLimit) : '100',
                );
                if (Array.isArray(data.prefetchMediaTypes) && data.prefetchMediaTypes.length > 0) {
                    setPrefetchMediaTypes(
                        data.prefetchMediaTypes.filter(
                            (item: unknown): item is 'movie' | 'series' =>
                                item === 'movie' || item === 'series',
                        ),
                    );
                } else {
                    setPrefetchMediaTypes(['movie', 'series']);
                }
                setPrefetchSearchKeywords(
                    Array.isArray(data.prefetchSearchKeywords)
                        ? data.prefetchSearchKeywords.map(String).filter(Boolean)
                        : [],
                );
            }
        });
        void refreshStats();
    }, [t, refreshStats]);

    const handleTogglePrefetchMediaType = (type: 'movie' | 'series') => {
        setPrefetchMediaTypes((prev) => {
            if (prev.includes(type)) {
                if (prev.length === 1) return prev;
                return prev.filter((item) => item !== type);
            }
            return [...prev, type];
        });
    };

    const handleAddPrefetchKeyword = () => {
        const parts = prefetchKeywordInput
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean);
        if (parts.length === 0) return;
        setPrefetchSearchKeywords((prev) => Array.from(new Set([...prev, ...parts])));
        setPrefetchKeywordInput('');
    };

    const handleRemovePrefetchKeyword = (keyword: string) => {
        setPrefetchSearchKeywords((prev) => prev.filter((item) => item !== keyword));
    };

    const handleClearAvailabilityCache = async () => {
        setIsClearingCache(true);
        try {
            await clearAvailabilityCache();
            await refreshStats();
        } finally {
            setIsClearingCache(false);
        }
    };

    return (
        <Card className="border-blue-500/30 bg-blue-950/15 text-white mt-6">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <CardTitle className="text-blue-200">{t('settings.api.indexer.title')}</CardTitle>
                    <CardDescription className="text-blue-100/70">
                        {t('settings.api.indexer.description')}
                    </CardDescription>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAdvancedMode((prev) => !prev)}
                    className="border-blue-400/30 bg-blue-900/20 text-blue-100 hover:bg-blue-900/40 self-start sm:self-auto"
                >
                    <SlidersHorizontal className="w-4 h-4 mr-2" />
                    {isAdvancedMode
                        ? t('settings.api.indexer.simpleMode')
                        : t('settings.api.indexer.advancedMode')}
                </Button>
            </CardHeader>
            <CardContent>
                <form onSubmit={handleIndexerSave} className="space-y-4">
                    <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="indexer-url">{t('settings.api.indexer.url')}</Label>
                            <Input
                                id="indexer-url"
                                placeholder="https://indexer.example.com"
                                value={indexerUrl}
                                onChange={(e) => setIndexerUrl(e.target.value)}
                                className="bg-slate-900 border-white/10 text-white"
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="indexer-token">{t('settings.api.indexer.token')}</Label>
                            <Input
                                id="indexer-token"
                                type="password"
                                placeholder={hasExistingToken ? "••••••••••••••••" : t('settings.api.indexer.token')}
                                value={indexerToken}
                                onChange={(e) => setIndexerToken(e.target.value)}
                                className="bg-slate-900 border-white/10 text-white"
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label>{t('settings.api.indexer.defaultQuality')}</Label>
                        <div className="flex flex-wrap gap-3">
                            {QUALITY_OPTIONS.map((option) => (
                                <label key={option} className="inline-flex items-center gap-2">
                                    <input
                                        type="checkbox"
                                        value={option}
                                        checked={indexerQualities.includes(option)}
                                        onChange={e => {
                                            const checked = e.target.checked;
                                            setIndexerQualities((prev) =>
                                                checked
                                                    ? [...prev, option]
                                                    : prev.filter((v) => v !== option)
                                            );
                                        }}
                                        className="accent-cyan-600"
                                    />
                                    <span>{option}</span>
                                </label>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label>{t('settings.api.indexer.defaultLanguage')}</Label>
                        <div className="flex flex-wrap gap-3">
                            {LANGUAGE_OPTIONS.map((option) => (
                                <label key={option} className="inline-flex items-center gap-2">
                                    <input
                                        type="checkbox"
                                        value={option}
                                        checked={indexerLanguages.includes(option)}
                                        onChange={e => {
                                            const checked = e.target.checked;
                                            setIndexerLanguages((prev) =>
                                                checked
                                                    ? [...prev, option]
                                                    : prev.filter((v) => v !== option)
                                            );
                                        }}
                                        className="accent-cyan-600"
                                    />
                                    <span>{option}</span>
                                </label>
                            ))}
                        </div>
                    </div>

                    <div className="flex items-center justify-between p-3.5 rounded-lg bg-slate-900/60 border border-white/10 mt-2">
                        <div className="space-y-0.5 pr-4">
                            <Label htmlFor="indexer-autodownload" className="text-white font-medium cursor-pointer text-sm">
                                Téléchargement automatique (Auto-Grab)
                            </Label>
                            <p className="text-xs text-white/60">
                                Dès qu'une release de votre wishlist est détectée avec la qualité/langue souhaitée, elle est automatiquement envoyée à Transmission.
                            </p>
                        </div>
                        <Switch
                            id="indexer-autodownload"
                            checked={indexerAutoDownload}
                            onCheckedChange={setIndexerAutoDownload}
                        />
                    </div>

                    {!isAdvancedMode &&
                        (Boolean(minSeeders) ||
                            Boolean(minSizeMb) ||
                            Boolean(maxSizeMb) ||
                            Boolean(excludedKeywordsInput.trim())) && (
                            <p className="text-xs text-blue-300/80">
                                {t('settings.api.indexer.advancedActiveHint')}
                            </p>
                        )}

                    {isAdvancedMode && (
                        <div className="space-y-4 rounded-lg border border-blue-400/20 bg-slate-900/50 p-4">
                            {indexerQualities.filter((q) => q !== 'all').length > 1 && (
                                <div className="space-y-2">
                                    <Label>{t('settings.api.indexer.qualityPriority')}</Label>
                                    <p className="text-xs text-white/60">
                                        {t('settings.api.indexer.qualityPriorityHint')}
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                        {indexerQualities
                                            .filter((q) => q !== 'all')
                                            .map((quality, idx, arr) => (
                                                <div
                                                    key={quality}
                                                    className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-slate-800 px-2.5 py-1 text-sm"
                                                >
                                                    <span className="text-xs text-white/50 mr-1">
                                                        #{idx + 1}
                                                    </span>
                                                    <span>{quality}</span>
                                                    <button
                                                        type="button"
                                                        disabled={idx === 0}
                                                        onClick={() => {
                                                            const next = [...arr];
                                                            [next[idx - 1], next[idx]] = [
                                                                next[idx],
                                                                next[idx - 1],
                                                            ];
                                                            setIndexerQualities(next);
                                                        }}
                                                        className="p-0.5 text-white/70 hover:text-white disabled:opacity-30"
                                                        aria-label={`Move ${quality} up`}
                                                    >
                                                        <ArrowUp className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={idx === arr.length - 1}
                                                        onClick={() => {
                                                            const next = [...arr];
                                                            [next[idx + 1], next[idx]] = [
                                                                next[idx],
                                                                next[idx + 1],
                                                            ];
                                                            setIndexerQualities(next);
                                                        }}
                                                        className="p-0.5 text-white/70 hover:text-white disabled:opacity-30"
                                                        aria-label={`Move ${quality} down`}
                                                    >
                                                        <ArrowDown className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            ))}
                                    </div>
                                </div>
                            )}

                            <div className="grid gap-4 sm:grid-cols-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="indexer-min-seeders">
                                        {t('settings.api.indexer.minSeeders')}
                                    </Label>
                                    <Input
                                        id="indexer-min-seeders"
                                        type="number"
                                        min="0"
                                        placeholder="0"
                                        value={minSeeders}
                                        onChange={(e) => setMinSeeders(e.target.value)}
                                        className="bg-slate-900 border-white/10 text-white"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="indexer-min-size">
                                        {t('settings.api.indexer.minSizeMb')}
                                    </Label>
                                    <Input
                                        id="indexer-min-size"
                                        type="number"
                                        min="0"
                                        placeholder="0"
                                        value={minSizeMb}
                                        onChange={(e) => setMinSizeMb(e.target.value)}
                                        className="bg-slate-900 border-white/10 text-white"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="indexer-max-size">
                                        {t('settings.api.indexer.maxSizeMb')}
                                    </Label>
                                    <Input
                                        id="indexer-max-size"
                                        type="number"
                                        min="0"
                                        placeholder="0"
                                        value={maxSizeMb}
                                        onChange={(e) => setMaxSizeMb(e.target.value)}
                                        className="bg-slate-900 border-white/10 text-white"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="indexer-excluded-keywords">
                                    {t('settings.api.indexer.excludedKeywords')}
                                </Label>
                                <Input
                                    id="indexer-excluded-keywords"
                                    placeholder={t('settings.api.indexer.excludedKeywordsPlaceholder')}
                                    value={excludedKeywordsInput}
                                    onChange={(e) => setExcludedKeywordsInput(e.target.value)}
                                    className="bg-slate-900 border-white/10 text-white"
                                />
                            </div>
                        </div>
                    )}

                    {!setup && (
                        <div className="space-y-4 rounded-xl border border-white/10 bg-black/20 p-4">
                            <div className="flex items-center justify-between gap-4">
                                <div>
                                    <p className="font-medium text-white">
                                        {isFr
                                            ? 'Pré-fetching automatique en arrière-plan'
                                            : 'Automatic background pre-fetching'}
                                    </p>
                                    <p className="text-xs text-white/55">
                                        {isFr
                                            ? 'Vérifie progressivement la disponibilité des médias vus au catalogue selon votre quota.'
                                            : 'Gradually checks catalog media availability in the background within your quota.'}
                                    </p>
                                </div>
                                <Switch
                                    checked={prefetchEnabled}
                                    onCheckedChange={setPrefetchEnabled}
                                />
                            </div>

                            {prefetchEnabled && (
                                <div className="space-y-4">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label htmlFor="indexer-prefetch-interval">
                                                {isFr
                                                    ? 'Intervalle minimum (secondes, min 15s)'
                                                    : 'Minimum interval (seconds, min 15s)'}
                                            </Label>
                                            <Input
                                                id="indexer-prefetch-interval"
                                                type="number"
                                                min="15"
                                                value={prefetchIntervalSeconds}
                                                onChange={(e) => setPrefetchIntervalSeconds(e.target.value)}
                                                className="bg-slate-900 border-white/10 text-white"
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label htmlFor="indexer-prefetch-daily">
                                                {isFr
                                                    ? 'Quota journalier max (requêtes / 24h)'
                                                    : 'Daily max quota (requests / 24h)'}
                                            </Label>
                                            <Input
                                                id="indexer-prefetch-daily"
                                                type="number"
                                                min="1"
                                                value={prefetchDailyLimit}
                                                onChange={(e) => setPrefetchDailyLimit(e.target.value)}
                                                className="bg-slate-900 border-white/10 text-white"
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-2 border-t border-white/10 pt-3">
                                        <span className="block text-sm font-medium text-white">
                                            {isFr ? 'Catégories à pré-fetcher' : 'Categories to pre-fetch'}
                                        </span>
                                        <div className="flex flex-wrap gap-4">
                                            <label className="inline-flex items-center gap-2 text-sm text-white/85 cursor-pointer select-none">
                                                <input
                                                    type="checkbox"
                                                    checked={prefetchMediaTypes.includes('movie')}
                                                    onChange={() => handleTogglePrefetchMediaType('movie')}
                                                    className="h-4 w-4 rounded border-white/25 bg-slate-900 text-blue-500"
                                                />
                                                <span>{isFr ? 'Films' : 'Movies'}</span>
                                            </label>
                                            <label className="inline-flex items-center gap-2 text-sm text-white/85 cursor-pointer select-none">
                                                <input
                                                    type="checkbox"
                                                    checked={prefetchMediaTypes.includes('series')}
                                                    onChange={() => handleTogglePrefetchMediaType('series')}
                                                    className="h-4 w-4 rounded border-white/25 bg-slate-900 text-blue-500"
                                                />
                                                <span>{isFr ? 'Séries' : 'Series'}</span>
                                            </label>
                                        </div>
                                    </div>

                                    <div className="space-y-2 border-t border-white/10 pt-3">
                                        <Label htmlFor="indexer-prefetch-keyword">
                                            {isFr
                                                ? 'Mots-clés / Tags de recherche (optionnel)'
                                                : 'Search keywords / tags (optional)'}
                                        </Label>
                                        <p className="text-xs text-white/55">
                                            {isFr
                                                ? 'Laissez vide pour parcourir tout le flux RSS, ou ajoutez des mots-clés (ex. 2026, 4K, VFF) : le pré-fetch en tirera un aléatoirement à chaque cycle.'
                                                : 'Leave empty to scan the full RSS feed, or add keywords (e.g. 2026, 4K, VFF): pre-fetch will pick one at random each cycle.'}
                                        </p>
                                        <div className="flex gap-2">
                                            <Input
                                                id="indexer-prefetch-keyword"
                                                placeholder={isFr ? 'Ex. 2026' : 'e.g. 2026'}
                                                value={prefetchKeywordInput}
                                                onChange={(e) => setPrefetchKeywordInput(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        handleAddPrefetchKeyword();
                                                    }
                                                }}
                                                className="bg-slate-900 border-white/10 text-white"
                                            />
                                            <Button
                                                type="button"
                                                variant="outline"
                                                onClick={handleAddPrefetchKeyword}
                                                className="border-white/15 bg-white/5 text-white hover:bg-white/10 gap-1.5 shrink-0"
                                            >
                                                <Plus className="w-4 h-4" />
                                                {isFr ? 'Ajouter' : 'Add'}
                                            </Button>
                                        </div>

                                        {prefetchSearchKeywords.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 pt-1">
                                                {prefetchSearchKeywords.map((kw) => (
                                                    <span
                                                        key={kw}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-blue-400/40 bg-blue-500/15 text-xs text-blue-100"
                                                    >
                                                        <span>{kw}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemovePrefetchKeyword(kw)}
                                                            aria-label={isFr ? `Retirer ${kw}` : `Remove ${kw}`}
                                                            className="text-blue-200/70 hover:text-white transition-colors"
                                                        >
                                                            <X className="w-3 h-3" />
                                                        </button>
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {availabilityStats && (
                                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-xs text-white/70">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <Database className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                                        <span>
                                            {isFr ? 'Cache :' : 'Cache:'}{' '}
                                            <strong className="text-emerald-300">
                                                {availabilityStats.stats.available}
                                            </strong>{' '}
                                            {isFr ? 'disponibles' : 'available'} /{' '}
                                            <strong className="text-white/80">
                                                {availabilityStats.stats.unavailable}
                                            </strong>{' '}
                                            {isFr ? 'indisponibles' : 'unavailable'}
                                        </span>
                                        <span>•</span>
                                        <span>
                                            {isFr ? 'Quota 24h :' : '24h quota:'}{' '}
                                            <strong className="text-white">
                                                {availabilityStats.prefetch.dailyUsed} /{' '}
                                                {availabilityStats.prefetch.dailyLimit}
                                            </strong>
                                        </span>
                                    </div>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        disabled={isClearingCache || availabilityStats.stats.total === 0}
                                        onClick={() => void handleClearAvailabilityCache()}
                                        className="h-7 px-2.5 text-xs border-white/15 bg-white/5 text-white/80 hover:bg-red-500/20 hover:text-red-200 hover:border-red-500/40 gap-1.5"
                                    >
                                        <Trash2 className="w-3 h-3" />
                                        {isFr ? 'Vider le cache' : 'Clear cache'}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}

                    {indexerMessage && <p className="text-sm text-emerald-300">{indexerMessage}</p>}
                    {indexerError && <p className="text-sm text-red-300">{indexerError}</p>}

                    {setup ? (
                        <div className="flex items-center justify-end gap-3">
                            <Button
                                type="submit"
                                disabled={isIndexerSaving}
                                className="bg-cyan-600 text-white hover:bg-cyan-700"
                            >
                                {isIndexerSaving ? t('settings.testing') : t('settings.testAndSave')}
                            </Button>
                        </div>
                    ) : (
                        <Button
                            type="submit"
                            disabled={isIndexerSaving}
                            className="bg-blue-600 hover:bg-blue-700 text-white"
                        >
                            {isIndexerSaving
                                ? t('settings.api.common.savingAndTesting')
                                : t('settings.api.common.saveAndTest')}
                        </Button>
                    )}
                </form>
            </CardContent>
        </Card>
    );
}
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { IndexerMovieResult, IndexerSeriesResult } from '../../../common/indexer';
import { useI18n } from '../i18n/LanguageProvider';
import { formatRelativeCheckedTime } from '../services/availabilityService';
import { addTorrentToClient } from '../services/torrentService';
import { IndexerResultsList } from './IndexerResultsList';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

export interface TorrentReleaseItem {
  title: string;
  link: string;
  downloadUrl?: string;
  guid?: string;
  pubDate?: string;
  size?: number | null;
  sizeBytes?: number | null;
  sizeHuman?: string | null;
  seeders?: number | null;
  leechers?: number | null;
  quality?: string | null;
  language?: string | null;
  categories?: string[];
}

export type TorrentResultsLabels = {
  quality: string;
  language: string;
  all: string;
  sort: string;
  date: string;
  size: string;
  season?: string;
  searching: string;
  empty: string;
  adding: string;
  addToClient: string;
  qualityBadge: (value: string) => string;
  languageBadge: (value: string) => string;
  sizeBadge: (value: string) => string;
  seeders: (count: number) => string;
  peers: (count: number) => string;
  categories: (value: string) => string;
  previous: string;
  current: (current: number, total: number) => string;
  page: (page: number) => string;
  next: string;
  sortByDateAria: string;
  sortBySizeAria: string;
  groupBy?: string;
  groupBySeason?: string;
  groupByEpisode?: string;
  seasonSection?: (season: number) => string;
  seasonPackSection?: string;
  seasonPackItem?: (season: number) => string;
  episodeSection?: (season: number, episode: number) => string;
  singleEpisodeSection?: (episode: number) => string;
  completeSeriesSection?: string;
  unclassifiedSection?: string;
  resultsCount?: (count: number) => string;
  packBadge?: string;
  episodeBadge?: (episode: number) => string;
};

export interface FilterOption {
  quality?: string;
  language?: string;
  season?: string;
  sortBy: 'size' | 'date';
  sortOrder: 'asc' | 'desc';
}

export type { SeriesGroupMode } from '../services/indexerGrouping';

interface TorrentResultsPanelProps {
  title: string;
  description?: string;
  type: 'movie' | 'series';
  filter: FilterOption;
  onFilterChange: (filter: FilterOption) => void;
  availableReleaseSeasons?: string[];
  availableReleaseLanguages: string[];
  isReleaseLoading: boolean;
  releaseError: string | null;
  filteredResults: IndexerMovieResult[] | IndexerSeriesResult[];
  locale: string;
  labels: TorrentResultsLabels;
  lastCheckedAt?: string | null;
  onRefresh?: () => void;
}

const QUALITY_OPTIONS = ['2160p', '1080p', '720p', '480p', 'bluray', 'webdl', 'hdtv'];

function formatQualityOptionLabel(quality: string): string {
  if (quality === 'bluray') return 'BluRay';
  if (quality === 'webdl') return 'WEB-DL';
  return quality.toUpperCase();
}

export function TorrentResultsPanel({
  title,
  description,
  type,
  filter,
  onFilterChange,
  availableReleaseSeasons,
  availableReleaseLanguages,
  isReleaseLoading,
  releaseError,
  filteredResults,
  locale,
  labels,
  lastCheckedAt,
  onRefresh,
}: Readonly<TorrentResultsPanelProps>) {
  const { t } = useI18n();
  const [addingTorrentLink, setAddingTorrentLink] = useState<string | null>(null);
  const [torrentStatus, setTorrentStatus] = useState<string | null>(null);
  const [torrentError, setTorrentError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const activeFilterCount =
    (availableReleaseSeasons && filter.season && filter.season !== 'all' ? 1 : 0) +
    (filter.quality && filter.quality !== 'all' ? 1 : 0) +
    (filter.language && filter.language !== 'all' ? 1 : 0);

  const accentBorderClass =
    type === 'movie'
      ? 'border-purple-500/50 bg-purple-500/10'
      : 'border-cyan-500/50 bg-cyan-500/10';
  const accentBadgeClass = type === 'movie' ? 'bg-purple-600' : 'bg-cyan-600';

  const handleAddTorrent = async (target: IndexerSeriesResult | IndexerMovieResult) => {
    setTorrentStatus(null);
    setTorrentError(null);
    const link = target.downloadUrl || target.link || target.guid;
    setAddingTorrentLink(link);

    try {
      const response = await addTorrentToClient(target.guid, type);
      setTorrentStatus(
        response.duplicate
          ? t('seriesDetails.messages.duplicateTorrent')
          : t('seriesDetails.messages.torrentAdded'),
      );
    } catch (error) {
      setTorrentError(
        error instanceof Error ? error.message : t('seriesDetails.errors.addTorrentFailed'),
      );
    } finally {
      setAddingTorrentLink(null);
    }
  };

  return (
    <Card className="bg-white/5 border-white/10 w-full min-w-0 overflow-hidden">
      <CardContent className="p-4 sm:p-6 space-y-4 min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-xl font-semibold text-white">{title}</h3>
            {description ? <p className="text-sm text-white/60 mt-1">{description}</p> : null}
            {lastCheckedAt ? (
              <p
                className="text-xs text-white/50 mt-1"
                title={new Date(lastCheckedAt).toLocaleString(locale)}
              >
                {locale.startsWith('fr') ? 'Vérifié ' : 'Checked '}
                {formatRelativeCheckedTime(lastCheckedAt, locale.startsWith('fr') ? 'fr' : 'en')}
              </p>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onRefresh ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRefresh}
                disabled={isReleaseLoading}
                title={locale.startsWith('fr') ? "Relancer la recherche sur l'indexer" : 'Refresh indexer search'}
                className="h-9 px-3 border-white/15 bg-white/5 text-white hover:bg-white/10 gap-2 shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${isReleaseLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">
                  {locale.startsWith('fr') ? 'Rafraîchir' : 'Refresh'}
                </span>
              </Button>
            ) : null}

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFiltersOpen((prev) => !prev)}
              aria-expanded={filtersOpen}
              className={`h-9 px-3 border-white/15 bg-white/5 text-white hover:bg-white/10 gap-2 shrink-0 ${
                filtersOpen || activeFilterCount > 0 ? accentBorderClass : ''
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">{t('home.filters')}</span>
              {activeFilterCount > 0 && (
                <span
                  className={`w-5 h-5 rounded-full ${accentBadgeClass} text-[11px] font-medium flex items-center justify-center text-white`}
                >
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </div>
        </div>

        {filtersOpen ? (
          <div className="flex flex-wrap items-center gap-3 sm:gap-4 min-w-0 pt-1">
          {availableReleaseSeasons ? (
            <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
              <label className="text-sm text-white/70 whitespace-nowrap font-medium shrink-0">
                {labels.season}
              </label>
              <select
                value={filter.season || 'all'}
                onChange={(event) => onFilterChange({ ...filter, season: event.target.value })}
                className="w-full sm:w-auto max-w-full min-w-0 bg-slate-900 border border-white/20 text-white rounded-md px-3 py-2 text-sm"
              >
                <option value="all">{labels.all}</option>
                {availableReleaseSeasons.map((season) => (
                  <option key={season} value={season}>
                    {season}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
            <label className="text-sm text-white/70 font-medium whitespace-nowrap shrink-0">
              {labels.quality}
            </label>
            <select
              value={filter.quality || 'all'}
              onChange={(event) => onFilterChange({ ...filter, quality: event.target.value })}
              className="w-full sm:w-auto max-w-full min-w-0 bg-slate-900 border border-white/20 text-white rounded-md px-3 py-2 text-sm"
            >
              <option value="all">{labels.all}</option>
              {QUALITY_OPTIONS.map((quality) => (
                <option key={quality} value={quality}>
                  {formatQualityOptionLabel(quality)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
            <label className="text-sm text-white/70 font-medium whitespace-nowrap shrink-0">
              {labels.language}
            </label>
            <select
              value={filter.language || 'all'}
              onChange={(event) => onFilterChange({ ...filter, language: event.target.value })}
              className="w-full sm:w-auto max-w-full min-w-0 bg-slate-900 border border-white/20 text-white rounded-md px-3 py-2 text-sm"
            >
              <option value="all">{labels.all}</option>
              {availableReleaseLanguages.map((itemLanguage) => (
                <option key={itemLanguage} value={itemLanguage}>
                  {itemLanguage}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto min-w-0 flex-wrap">
            <span className="text-sm text-white/70 font-medium shrink-0">{labels.sort}</span>
            <ToggleGroup
              type="single"
              value={filter.sortBy}
              onValueChange={(value) => {
                if (value) {
                  onFilterChange({ ...filter, sortBy: value as 'size' | 'date' });
                }
              }}
              className="border border-white/20 rounded-md bg-slate-900/30 shrink-0"
            >
              <ToggleGroupItem
                value="date"
                aria-label={labels.sortByDateAria}
                className="text-sm data-[state=on]:bg-cyan-600 data-[state=on]:text-white hover:bg-white/10 data-[state=off]:text-white/60 data-[state=off]:hover:text-white/80"
              >
                {labels.date}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="size"
                aria-label={labels.sortBySizeAria}
                className="text-sm data-[state=on]:bg-cyan-600 data-[state=on]:text-white hover:bg-white/10 data-[state=off]:text-white/60 data-[state=off]:hover:text-white/80"
              >
                {labels.size}
              </ToggleGroupItem>
            </ToggleGroup>
            <Button
              size="sm"
              onClick={() =>
                onFilterChange({
                  ...filter,
                  sortOrder: filter.sortOrder === 'desc' ? 'asc' : 'desc',
                })
              }
              className="h-9 px-3 border border-white/20 text-white/80 hover:text-white hover:bg-white/10 hover:border-white/30 transition-all shrink-0"
            >
              {filter.sortOrder === 'desc' ? '↓' : '↑'}
            </Button>
          </div>
          </div>
        ) : null}

        {isReleaseLoading ? <p className="text-sm text-white/60">{labels.searching}</p> : null}
        {releaseError ? <p className="text-sm text-red-300">{releaseError}</p> : null}
        {torrentStatus && !releaseError ? (
          <p className="text-sm text-emerald-300">{torrentStatus}</p>
        ) : null}
        {torrentError ? <p className="text-sm text-red-300">{torrentError}</p> : null}

        {!isReleaseLoading && !releaseError && filteredResults.length === 0 ? (
          <p className="text-sm text-white/60">{labels.empty}</p>
        ) : null}

        {!isReleaseLoading && !releaseError && filteredResults.length > 0 ? (
          <IndexerResultsList
            items={filteredResults}
            type={type}
            locale={locale}
            addingTorrentLink={addingTorrentLink}
            onAddTorrent={handleAddTorrent}
            showPagination={type === 'movie'}
            labels={labels}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

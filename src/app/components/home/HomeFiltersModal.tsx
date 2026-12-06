import type { AvailabilityFilterMode } from '../../../../common/indexer';
import { Input } from '../ui/input';
import { useI18n, Translator } from '../../i18n/LanguageProvider';

interface GenreOption {
  id: number;
  name: string;
}

interface HomeFiltersModalProps {
  isOpen: boolean;
  genreFilter: string;
  onGenreChange: (genre: string) => void;
  availableGenres: GenreOption[];
  languageFilter: string;
  onLanguageChange: (lang: string) => void;
  availableLanguages: string[];
  getLanguageLabel: (lang: string, t: Translator) => string;
  yearFrom: string;
  onYearFromChange: (val: string) => void;
  yearTo: string;
  onYearToChange: (val: string) => void;
  minRating: string;
  onMinRatingChange: (val: string) => void;
  availabilityFilter: AvailabilityFilterMode;
  onAvailabilityChange: (mode: AvailabilityFilterMode) => void;
  activeFilterCount: number;
  onResetFilters: () => void;
}

export function HomeFiltersModal({
  isOpen,
  genreFilter,
  onGenreChange,
  availableGenres,
  languageFilter,
  onLanguageChange,
  availableLanguages,
  getLanguageLabel,
  yearFrom,
  onYearFromChange,
  yearTo,
  onYearToChange,
  minRating,
  onMinRatingChange,
  availabilityFilter,
  onAvailabilityChange,
}: Readonly<HomeFiltersModalProps>) {
  const { t, language } = useI18n();
  const isFr = language === 'fr';

  if (!isOpen) {
    return null;
  }

  const selectClassName =
    'seedflix-select h-10 w-full rounded-xl border border-white/15 bg-slate-950/75 px-3 text-sm text-white hover:border-white/30 focus:border-purple-400 focus:outline-none focus:ring-2 focus:ring-purple-500/25 transition-colors cursor-pointer';

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 backdrop-blur-md border border-white/10 space-y-5 shadow-xl animate-in fade-in-50 duration-200">
      {/* Row 1: Genre, Language, Minimum Rating */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label
            htmlFor="home-filter-genre"
            className="block text-xs font-medium text-white/70"
          >
            {t('home.genreLabel')}
          </label>
          <select
            id="home-filter-genre"
            value={genreFilter}
            onChange={(e) => onGenreChange(e.target.value)}
            className={selectClassName}
          >
            <option value="all">{t('home.allGenres')}</option>
            {availableGenres.map((genre) => (
              <option key={genre.id} value={genre.name}>
                {genre.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="home-filter-language"
            className="block text-xs font-medium text-white/70"
          >
            {t('home.languageLabel')}
          </label>
          <select
            id="home-filter-language"
            value={languageFilter}
            onChange={(e) => onLanguageChange(e.target.value)}
            className={selectClassName}
          >
            <option value="all">{t('home.allLanguages')}</option>
            {availableLanguages.map((lang) => (
              <option key={lang} value={lang}>
                {getLanguageLabel(lang, t)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="home-filter-rating"
            className="block text-xs font-medium text-white/70"
          >
            {t('home.ratingLabel')}
          </label>
          <select
            id="home-filter-rating"
            value={minRating}
            onChange={(e) => onMinRatingChange(e.target.value)}
            className={selectClassName}
          >
            <option value="0">{t('home.allRatings')}</option>
            <option value="6">{t('home.minRating', { value: 6 })}</option>
            <option value="7">{t('home.minRating', { value: 7 })}</option>
            <option value="8">{t('home.minRating', { value: 8 })}</option>
            <option value="9">{t('home.minRating', { value: 9 })}</option>
          </select>
        </div>
      </div>

      {/* Row 2: Year Range & Indexer Availability Segmented Control */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1 border-t border-white/10">
        <div className="space-y-2">
          <span className="block text-xs font-medium text-white/70">
            {t('home.yearLabel')}
          </span>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={1900}
              max={2100}
              aria-label={t('home.minYear')}
              placeholder="Min (2010)"
              value={yearFrom}
              onChange={(e) => onYearFromChange(e.target.value)}
              className="h-10 rounded-xl bg-slate-950/75 border-white/15 text-white placeholder:text-white/35"
            />
            <span className="text-xs text-white/40 shrink-0">—</span>
            <Input
              type="number"
              min={1900}
              max={2100}
              aria-label={t('home.maxYear')}
              placeholder="Max (2026)"
              value={yearTo}
              onChange={(e) => onYearToChange(e.target.value)}
              className="h-10 rounded-xl bg-slate-950/75 border-white/15 text-white placeholder:text-white/35"
            />
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-white/70">
            {isFr ? 'Disponibilité Indexer' : 'Indexer Availability'}
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/15 bg-slate-950/75 p-1 h-10">
            <button
              type="button"
              onClick={() => onAvailabilityChange('all')}
              aria-pressed={availabilityFilter === 'all'}
              className={`rounded-lg text-xs font-medium transition-colors px-2 truncate ${
                availabilityFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isFr ? 'Tous' : 'All'}
            </button>
            <button
              type="button"
              onClick={() => onAvailabilityChange('available_only')}
              aria-pressed={availabilityFilter === 'available_only'}
              title={
                isFr
                  ? 'Uniquement les médias déjà trouvés sur l’indexer'
                  : 'Only media already found on the indexer'
              }
              className={`rounded-lg text-xs font-medium transition-colors px-2 truncate ${
                availabilityFilter === 'available_only'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isFr ? 'Disponibles' : 'Available'}
            </button>
            <button
              type="button"
              onClick={() => onAvailabilityChange('hide_unavailable')}
              aria-pressed={availabilityFilter === 'hide_unavailable'}
              title={
                isFr
                  ? 'Garde les médias non vérifiés, mais masque ceux déjà connus à 0 résultat'
                  : 'Keep unchecked media, hide those known to have 0 results'
              }
              className={`rounded-lg text-xs font-medium transition-colors px-2 truncate ${
                availabilityFilter === 'hide_unavailable'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isFr ? 'Masquer indisponibles' : 'Hide unavailable'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

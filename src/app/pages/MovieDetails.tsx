import { ArrowLeft, Calendar, ChevronDown, ChevronUp, Clock, Download, Star, User, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { FilterOption, TorrentResultsPanel } from '../components/TorrentResultsPanel';
import { TrailersSection } from '../components/TrailersSection';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { WishlistButtons, WishlistMode } from '../components/WishlistDropdown';
import { useI18n } from '../i18n/LanguageProvider';
import { normalizeIndexerLanguage, normalizeQuality } from '../services/indexerNormalization';
import {
  getMovieById,
  searchMovieReleases,
} from '../services/movieService';
import { buildTorrentResultsLabels } from '../services/torrentResultsLabels';
import {
  addToWishlist,
  removeFromWishlist,
  getWishlistItem,
  updateWishlistAutoGrab,
} from '../services/wishlistService';
import type { Movie } from '../types/movie';
import { IndexerMovieResult } from '../../../common/indexer';
import { getTmdbVideos, extractTrailers, TmdbVideo } from '../services/tmdbService';

import { CollectionSagaSection } from '../components/CollectionSagaSection';
import { SimilarMediaSection } from '../components/SimilarMediaSection';
import { PersonFilmographyModal } from '../components/PersonFilmographyModal';

export type { TmdbVideo };
export const extractMovieTrailers = extractTrailers;


export function MovieDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [selectedPerson, setSelectedPerson] = useState<{ id: number; name: string } | null>(null);
  const [isPlotExpanded, setIsPlotExpanded] = useState(false);
  const [mobileTab, setMobileTab] = useState<'downloads' | 'info'>('downloads');

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    setIsPlotExpanded(false);
    setMobileTab('downloads');
  }, [id]);
  const { t, language } = useI18n();
  const [movie, setMovie] = useState<Movie | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [inWishlist, setInWishlist] = useState(false);
  const [isAutoGrab, setIsAutoGrab] = useState(false);
  const [releaseResults, setReleaseResults] = useState<IndexerMovieResult[]>([]);
  const [isReleaseLoading, setIsReleaseLoading] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [trailersList, setTrailersList] = useState<TmdbVideo[]>([]);
  const [filter, setFilter] = useState<FilterOption>({ quality: 'all', language: 'all', season: 'all', sortBy: 'date', sortOrder: 'desc' });

  const filteredReleaseResults = useMemo(() => {
    let results = releaseResults.filter((item) => {
      const languageOk =
        filter.language === 'all' || normalizeIndexerLanguage(item.language) === filter.language;

      if (filter.quality === 'all') {
        return languageOk;
      }

      return normalizeQuality(item.quality) === filter.quality && languageOk;
    });

    // Apply sorting
    if (filter.sortBy === 'size') {
      results.sort((a, b) => {
        const sizeA = a.size || 0;
        const sizeB = b.size || 0;
        return filter.sortOrder === 'desc' ? sizeB - sizeA : sizeA - sizeB;
      });
    } else if (filter.sortBy === 'date') {
      results.sort((a, b) => {
        const dateA = a.pubDate ? new Date(a.pubDate).getTime() : 0;
        const dateB = b.pubDate ? new Date(b.pubDate).getTime() : 0;
        return filter.sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
      });
    }

    return results;
  }, [releaseResults, filter]);

  const availableReleaseLanguages = Array.from(
    new Set(releaseResults.map((item) => normalizeIndexerLanguage(item.language)).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, 'fr'));

  const torrentPanelLabels = useMemo(
    () => buildTorrentResultsLabels(t, { sectionKey: 'movieDetails' }),
    [t],
  );

  useEffect(() => {
    if (!id) return;
    const movieId = Number(id);
    if (!Number.isFinite(movieId)) return;

    void loadMovieDetails(movieId);
    void loadMovieTrailers(movieId);
  }, [id, language]);

  const loadMovieDetails = async (movieId: number) => {
    setIsLoading(true);
    try {
      const movieData = await getMovieById(movieId, language);
      setMovie(movieData);
      if (movieData) {
        const wishlistItem = await getWishlistItem(movieData.id, 'movie');
        setInWishlist(Boolean(wishlistItem));
        setIsAutoGrab(Boolean(wishlistItem?.autoGrab));
      } else {
        setReleaseResults([]);
      }
    } catch (error) {
      console.error('Error loading movie details:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const loadMovieTrailers = async (movieId: number) => {
    try {
      const videos = await getTmdbVideos(movieId, 'movie');
      const allVideos = videos?.results || [];
      const sortedTrailers = extractMovieTrailers(allVideos, 'fr')[0];
      const englishTrailers = extractMovieTrailers(allVideos, 'en')[0];
      const combinedTrailers = [sortedTrailers, englishTrailers]
        .filter((t): t is TmdbVideo => Boolean(t?.key))
        .filter((v, idx, arr) => arr.findIndex((x) => x.key === v.key) === idx);
      setTrailersList(combinedTrailers);
    } catch (error) {
      console.error('Error loading trailers:', error);
      setTrailersList([]);
    }
  };

  const wishlistMode: WishlistMode = !inWishlist ? 'none' : isAutoGrab ? 'autograb' : 'classic';

  const handleToggleClassic = async () => {
    if (!movie) return;
    if (inWishlist) {
      setInWishlist(false);
      setIsAutoGrab(false);
      await removeFromWishlist(movie.id);
      toast.info(`"${movie.title}" retiré des favoris`);
    } else {
      setInWishlist(true);
      setIsAutoGrab(false);
      await addToWishlist(movie.id, false);
      toast.success(`"${movie.title}" ajouté aux favoris`);
    }
    window.dispatchEvent(new CustomEvent('seedflix:wishlist-refresh-request'));
    window.dispatchEvent(new CustomEvent('seedflix:notifications-refresh-request'));
  };

  const handleToggleAutoGrab = async () => {
    if (!movie) return;
    if (isAutoGrab) {
      setIsAutoGrab(false);
      await updateWishlistAutoGrab(movie.id, 'movie', false);
      toast.info(`Auto-Grab désactivé pour "${movie.title}"`);
    } else {
      setInWishlist(true);
      setIsAutoGrab(true);
      if (!inWishlist) {
        await addToWishlist(movie.id, true);
      } else {
        await updateWishlistAutoGrab(movie.id, 'movie', true);
      }
      toast.success(`"${movie.title}" ajouté en Auto-Grab (Téléchargement auto)`);
    }
    window.dispatchEvent(new CustomEvent('seedflix:wishlist-refresh-request'));
    window.dispatchEvent(new CustomEvent('seedflix:notifications-refresh-request'));
  };

  useEffect(() => {
    if (movie) {
      void loadReleases(movie.id);
    }
  }, [filter.season, movie]);

  const loadReleases = async (tmdbId: number, refresh = false) => {
    setIsReleaseLoading(true);
    setReleaseError(null);
    try {
      const indexerResponse = await searchMovieReleases(
        { tmdbId: tmdbId, limit: 100, refresh }
      );
      setReleaseResults(indexerResponse.items);
      setLastCheckedAt(indexerResponse.lastCheckedAt || new Date().toISOString());
    } catch (indexerError) {
      setReleaseError(
        indexerError instanceof Error
          ? indexerError.message
          : t('movieDetails.errors.indexerSearchFailed'),
      );
      setReleaseResults([]);
    } finally {
      setIsReleaseLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-8">
        <div className="h-10 w-32 bg-white/5 rounded animate-pulse" />
        <div className="grid lg:grid-cols-3 gap-8">
          <div className="lg:col-span-1">
            <div className="aspect-[2/3] bg-white/5 rounded-lg animate-pulse" />
          </div>
          <div className="lg:col-span-2 space-y-6">
            <div className="h-10 w-3/4 bg-white/5 rounded animate-pulse" />
            <div className="h-6 w-1/2 bg-white/5 rounded animate-pulse" />
            <div className="h-20 w-full bg-white/5 rounded animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!movie) {
    return (
      <div className="text-center py-12">
        <h2 className="text-2xl font-bold text-white mb-4">{t('movieDetails.notFoundTitle')}</h2>
        <Link to="/">
          <Button className="bg-purple-600 hover:bg-purple-700 text-white">
            <ArrowLeft className="w-4 h-4 mr-2" />
            {t('movieDetails.backHome')}
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-3 sm:space-y-5 lg:space-y-8 overflow-x-hidden">
      {/* Back Button and Wishlist */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Button
          onClick={() => void navigate(-1)}
          variant="outline"
          size="sm"
          className="border-purple-500/30 bg-purple-600/10 text-white hover:bg-purple-600/20 hover:border-purple-500/50"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          {t('movieDetails.back')}
        </Button>

        <div className="flex items-center gap-2">
          <WishlistButtons
            mode={wishlistMode}
            onToggleClassic={handleToggleClassic}
            onToggleAutoGrab={handleToggleAutoGrab}
          />
        </div>
      </div>

      {/* Hero Backdrop (Desktop & Mobile compact) */}
      {movie.backdrop ? (
        <div className="relative rounded-xl overflow-hidden border border-white/10 bg-slate-950/60">
          <div className="relative w-full h-44 sm:h-56 md:h-72 lg:h-96">
            <img src={movie.backdrop} alt={movie.title} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/65 to-transparent" />

            {/* Desktop Hero Title */}
            <div className="hidden lg:block absolute bottom-0 left-0 right-0 p-8">
              <h1 className="text-4xl font-bold text-white mb-1.5 line-clamp-2">{movie.title}</h1>
              {movie.originalTitle && movie.originalTitle !== movie.title && (
                <p className="text-white/70 text-base line-clamp-1">{movie.originalTitle}</p>
              )}
            </div>

            {/* Mobile Compact Hero Overlay */}
            <div className="lg:hidden absolute inset-x-0 bottom-0 p-3.5 sm:p-5 flex items-end gap-3.5">
              <img
                src={movie.poster}
                alt={movie.title}
                className="w-20 sm:w-24 aspect-[2/3] object-cover rounded-lg border border-white/20 shadow-xl shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <h1 className="text-xl sm:text-2xl font-bold text-white leading-tight line-clamp-2">
                  {movie.title}
                </h1>
                {movie.originalTitle && movie.originalTitle !== movie.title && (
                  <p className="text-xs sm:text-sm text-white/60 line-clamp-1">
                    {movie.originalTitle}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/80 pt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 fill-yellow-500 text-yellow-500" />
                    <strong className="text-white">{movie.rating}</strong>
                  </span>
                  <span>{movie.year}</span>
                  <span>{movie.duration}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="lg:hidden flex items-start gap-3.5">
          <img
            src={movie.poster}
            alt={movie.title}
            className="w-20 sm:w-24 aspect-[2/3] object-cover rounded-lg border border-white/15 shadow-lg shrink-0"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-white leading-tight">{movie.title}</h1>
            {movie.originalTitle && movie.originalTitle !== movie.title && (
              <p className="text-xs sm:text-sm text-white/50">{movie.originalTitle}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/80">
              <span className="inline-flex items-center gap-1">
                <Star className="w-3.5 h-3.5 fill-yellow-500 text-yellow-500" />
                <strong className="text-white">{movie.rating}</strong>
              </span>
              <span>{movie.year}</span>
              <span>{movie.duration}</span>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Grid */}
      <div className="grid lg:grid-cols-3 gap-6 lg:gap-8">
        {/* Left Column (Desktop Poster + Director) */}
        <div className="hidden lg:block lg:col-span-1 space-y-5">
          <Card className="overflow-hidden bg-white/5 border-white/10">
            <img
              src={movie.poster}
              alt={movie.title}
              className="w-full aspect-[2/3] object-cover"
            />
          </Card>

          {/* Desktop Director (clean, no heavy card) */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/50">
              <User className="w-3.5 h-3.5 text-purple-400" />
              <span>{t('movieDetails.director')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {movie.directorsList && movie.directorsList.length > 0 ? (
                movie.directorsList.map((dir) => (
                  <button
                    key={dir.id}
                    type="button"
                    onClick={() => setSelectedPerson({ id: dir.id, name: dir.name })}
                    className="px-2.5 py-1 rounded-full border border-purple-500/30 bg-purple-500/10 text-purple-200 hover:bg-purple-500/25 hover:text-white transition-colors text-xs font-medium cursor-pointer"
                  >
                    {dir.name}
                  </button>
                ))
              ) : (
                <p className="text-white/80 text-sm break-words">{movie.director}</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-2 space-y-5 w-full min-w-0">
          {/* Desktop Title (if no backdrop) & Metadata + Trailers */}
          {!movie.backdrop && (
            <div className="hidden lg:block">
              <h1 className="text-4xl font-bold text-white mb-1.5">{movie.title}</h1>
              {movie.originalTitle && movie.originalTitle !== movie.title && (
                <p className="text-lg text-white/50">{movie.originalTitle}</p>
              )}
            </div>
          )}

          {/* Metadata & Rating Row */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 text-sm text-white/75">
              <Badge className="bg-purple-600/80 text-white border-0">{movie.genre}</Badge>

              <div className="hidden lg:inline-flex items-center gap-1.5 bg-yellow-500/15 px-2.5 py-1 rounded-md border border-yellow-500/25">
                <Star className="w-4 h-4 fill-yellow-500 text-yellow-500" />
                <span className="font-bold text-white">{movie.rating}</span>
                <span className="text-white/50 text-xs">/10</span>
              </div>

              {!!movie.voteCount && (
                <span className="text-xs text-white/55">
                  {t('movieDetails.votes', { count: movie.voteCount.toLocaleString() })}
                </span>
              )}

              <div className="hidden lg:inline-flex items-center gap-1.5 text-white/70">
                <Calendar className="w-4 h-4 text-white/50" />
                <span>{movie.year}</span>
              </div>
              <div className="hidden lg:inline-flex items-center gap-1.5 text-white/70">
                <Clock className="w-4 h-4 text-white/50" />
                <span>{movie.duration}</span>
              </div>
            </div>

            {/* Mobile Inline Director */}
            <div className="lg:hidden flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-xs leading-normal">
              <span className="text-white/55">{t('movieDetails.director')} :</span>
              {movie.directorsList && movie.directorsList.length > 0 ? (
                movie.directorsList.map((dir, index) => (
                  <span key={dir.id} className="inline-flex items-baseline">
                    <button
                      type="button"
                      onClick={() => setSelectedPerson({ id: dir.id, name: dir.name })}
                      className="text-purple-300 hover:text-purple-200 underline underline-offset-2 cursor-pointer font-medium text-left"
                    >
                      {dir.name}
                    </button>
                    {index < movie.directorsList!.length - 1 && (
                      <span className="text-white/50">,</span>
                    )}
                  </span>
                ))
              ) : (
                <span className="text-white/85 font-medium">{movie.director}</span>
              )}
            </div>
          </div>

          {/* Compact Trailers Pills */}
          <TrailersSection trailers={trailersList} mediaTitle={movie.title} type="movie" compact />

          {/* Collapsible Synopsis */}
          {movie.plot && (
            <div className="space-y-1.5">
              <p
                className={`text-white/80 text-sm sm:text-base leading-relaxed break-words ${
                  isPlotExpanded ? '' : 'line-clamp-3'
                }`}
              >
                {movie.plot}
              </p>
              {movie.plot.length > 160 && (
                <button
                  type="button"
                  onClick={() => setIsPlotExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-purple-300 hover:text-purple-200 cursor-pointer"
                >
                  {isPlotExpanded ? (
                    <>
                      {language === 'fr' ? 'Réduire' : 'Show less'}
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      {language === 'fr' ? 'Lire la suite' : 'Read more'}
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* Mobile Section Switcher (Downloads first!) */}
          <div className="lg:hidden grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white/5 border border-white/10">
            <button
              type="button"
              onClick={() => setMobileTab('downloads')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer ${
                mobileTab === 'downloads'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{language === 'fr' ? 'Téléchargements' : 'Downloads'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('info')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer ${
                mobileTab === 'info'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{language === 'fr' ? 'Casting & Saga' : 'Cast & Saga'}</span>
            </button>
          </div>

          {/* Torrents Search / Releases (Tab 1 on mobile, always visible right after synopsis on desktop) */}
          <div className={mobileTab === 'downloads' ? 'block' : 'hidden lg:block'}>
            <TorrentResultsPanel
              title={t('movieDetails.indexer.title')}
              filter={filter}
              type="movie"
              onFilterChange={setFilter}
              availableReleaseLanguages={availableReleaseLanguages}
              isReleaseLoading={isReleaseLoading}
              releaseError={releaseError}
              filteredResults={filteredReleaseResults}
              locale={language === 'fr' ? 'fr-FR' : 'en-US'}
              labels={torrentPanelLabels}
              lastCheckedAt={lastCheckedAt}
              onRefresh={movie ? () => void loadReleases(movie.id, true) : undefined}
            />
          </div>

          {/* Cast, Saga & Similar (Tab 2 on mobile, below downloads on desktop) */}
          <div className={`space-y-6 ${mobileTab === 'info' ? 'block' : 'hidden lg:block'}`}>
            {/* Cast (Clean Horizontal Scroll) */}
            {movie.actors.length > 0 && (
              <section className="space-y-3 pt-2 lg:border-t lg:border-white/10">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-purple-400 shrink-0" />
                  <h3 className="text-base sm:text-lg font-semibold text-white">
                    {t('movieDetails.cast')}
                  </h3>
                </div>

                <div className="-mx-4 lg:mx-0 flex overflow-x-auto no-scrollbar scroll-smooth touch-auto py-1 px-4 lg:px-0">
                  <div className="flex gap-2">
                    {movie.castMembers && movie.castMembers.length > 0 ? (
                      movie.castMembers.map((actor) => (
                        <button
                          key={actor.id}
                          type="button"
                          onClick={() => setSelectedPerson({ id: actor.id, name: actor.name })}
                          className="shrink-0 border border-white/15 text-white bg-white/5 hover:bg-white/15 hover:border-purple-400/50 px-3 py-2 rounded-lg text-xs transition-all cursor-pointer flex flex-col items-start gap-0.5 text-left"
                        >
                          <span className="font-semibold text-white whitespace-nowrap">
                            {actor.name}
                          </span>
                          {actor.character && (
                            <span className="text-[11px] text-white/50 whitespace-nowrap max-w-[160px] truncate">
                              {actor.character}
                            </span>
                          )}
                        </button>
                      ))
                    ) : (
                      movie.actors.map((actor, index) => (
                        <Badge
                          key={actor + index}
                          variant="outline"
                          className="shrink-0 border-white/20 text-white bg-white/5 px-3 py-1.5 whitespace-nowrap"
                        >
                          {actor}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Saga / Collection Section */}
            {movie.collection?.id ? (
              <CollectionSagaSection collectionId={movie.collection.id} currentMovieId={movie.id} />
            ) : null}

            {/* Similar and Recommended Movies */}
            <SimilarMediaSection id={movie.id} type="movie" />
          </div>
        </div>
      </div>

      {/* Person Filmography Modal */}
      <PersonFilmographyModal
        personId={selectedPerson?.id || null}
        personName={selectedPerson?.name}
        onClose={() => setSelectedPerson(null)}
      />
    </div>
  );
}

import { ArrowLeft, Calendar, Clock, Star, User } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { FilterOption, TorrentResultsPanel } from '../components/TorrentResultsPanel';
import { TrailersSection } from '../components/TrailersSection';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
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

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [id]);
  const { t, language } = useI18n();
  const [movie, setMovie] = useState<Movie | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [inWishlist, setInWishlist] = useState(false);
  const [isAutoGrab, setIsAutoGrab] = useState(false);
  const [releaseResults, setReleaseResults] = useState<IndexerMovieResult[]>([]);
  const [isReleaseLoading, setIsReleaseLoading] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [trailersList, setTrailersList] = useState<TmdbVideo[]>([]);
  const [selectedPerson, setSelectedPerson] = useState<{ id: number; name: string } | null>(null);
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

  const loadReleases = async (tmdbId: number) => {
    setIsReleaseLoading(true);
    setReleaseError(null);
    try {
      const indexerResponse = await searchMovieReleases(
        { tmdbId: tmdbId, limit: 100 }
      );
      setReleaseResults(indexerResponse.items);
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
    <div className="space-y-8 overflow-x-hidden">
      {/* Back Button and Wishlist */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Button
          onClick={() => navigate(-1)}
          variant="outline"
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

      {/* Backdrop Image */}
      {movie.backdrop && (
        <div className="relative mb-20 lg:mb-0">
          <div className="relative w-full h-44 sm:h-56 md:h-80 lg:h-96 rounded-lg overflow-hidden">
            <img src={movie.backdrop} alt={movie.title} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/50 to-transparent" />
            <div className="hidden lg:block absolute bottom-0 left-0 p-8">
              <h1 className="text-4xl font-bold text-white mb-2 line-clamp-2">{movie.title}</h1>
              {movie.originalTitle && movie.originalTitle !== movie.title && (
                <p className="text-white/70 text-lg line-clamp-1">{movie.originalTitle}</p>
              )}
            </div>
          </div>

          <div className="absolute -bottom-16 left-1/2 -translate-x-1/2 w-40 sm:w-44 md:w-48 lg:hidden">
            <Card className="overflow-hidden bg-white/5 border-white/20 shadow-2xl shadow-black/50">
              <img
                src={movie.poster}
                alt={movie.title}
                className="w-full aspect-[2/3] object-cover"
              />
            </Card>
          </div>
        </div>
      )}

      {/* Movie Header */}
      <div className="grid lg:grid-cols-3 gap-8">
        {/* Poster */}
        <div
          className={`lg:col-span-1 max-w-[280px] sm:max-w-sm lg:max-w-none mx-auto lg:mx-0 w-full ${movie.backdrop ? 'hidden lg:block' : ''}`}
        >
          <Card className="overflow-hidden bg-white/5 border-white/10">
            <img
              src={movie.poster}
              alt={movie.title}
              className="w-full aspect-[2/3] object-cover"
            />
          </Card>
        </div>

        {/* Details */}
        <div className={`lg:col-span-2 space-y-6 w-full min-w-0 ${movie.backdrop ? 'lg:pt-4' : ''}`}>
          <div>
            {movie.backdrop ? (
              <div className="lg:hidden">
                <h1 className="text-3xl font-bold text-white mb-2">{movie.title}</h1>
                {movie.originalTitle && movie.originalTitle !== movie.title && (
                  <p className="text-base text-white/50 mb-2">{movie.originalTitle}</p>
                )}
              </div>
            ) : (
              <>
                <h1 className="text-4xl font-bold text-white mb-2">{movie.title}</h1>
                {movie.originalTitle && movie.originalTitle !== movie.title && (
                  <p className="text-lg text-white/50 mb-2">{movie.originalTitle}</p>
                )}
              </>
            )}
            <div className="flex flex-wrap items-center gap-4 text-white/70">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5" />
                <span>{movie.year}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5" />
                <span>{movie.duration}</span>
              </div>
              <Badge className="bg-purple-600 text-white">{movie.genre}</Badge>
            </div>
          </div>

          {/* Rating */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 bg-yellow-500/20 px-4 py-2 rounded-lg border border-yellow-500/30">
              <Star className="w-6 h-6 fill-yellow-500 text-yellow-500" />
              <span className="text-2xl font-bold text-white">{movie.rating}</span>
              <span className="text-white/60">/10</span>
            </div>
            {!!(movie.voteCount) && (
              <span className="text-white/60">
                {t('movieDetails.votes', { count: movie.voteCount.toLocaleString() })}
              </span>
            )}
          </div>

          {/* Plot */}
          <div>
            <h2 className="text-2xl font-semibold text-white mb-3">{t('movieDetails.synopsis')}</h2>
            <p className="text-white/80 text-lg leading-relaxed break-words">{movie.plot}</p>
          </div>

          
          {/* Trailers */}
          <TrailersSection trailers={trailersList} mediaTitle={movie.title} type="movie" />

          {/* Director */}
          <Card className="bg-white/5 border-white/10 w-full min-w-0 overflow-hidden">
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-center gap-3 mb-4">
                <User className="w-5 h-5 text-purple-400" />
                <h3 className="text-xl font-semibold text-white">{t('movieDetails.director')}</h3>
              </div>
              <div className="flex flex-wrap gap-2">
                {movie.directorsList && movie.directorsList.length > 0 ? (
                  movie.directorsList.map((dir) => (
                    <button
                      key={dir.id}
                      type="button"
                      onClick={() => setSelectedPerson({ id: dir.id, name: dir.name })}
                      className="px-3 py-1.5 rounded-lg border border-purple-500/30 bg-purple-900/20 text-purple-200 hover:bg-purple-900/40 hover:text-white transition-all text-sm font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <User className="w-3.5 h-3.5" />
                      {dir.name}
                    </button>
                  ))
                ) : (
                  <p className="text-white/80 text-lg break-words">{movie.director}</p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Cast */}
          {movie.actors.length > 0 && (
            <Card className="bg-white/5 border-white/10 w-full min-w-0 overflow-hidden">
              <CardContent className="p-4 sm:p-6">
                <h3 className="text-xl font-semibold text-white mb-4">{t('movieDetails.cast')}</h3>
                <div className="flex flex-wrap gap-2">
                  {movie.castMembers && movie.castMembers.length > 0 ? (
                    movie.castMembers.map((actor) => (
                      <button
                        key={actor.id}
                        type="button"
                        onClick={() => setSelectedPerson({ id: actor.id, name: actor.name })}
                        className="border border-white/20 text-white bg-white/5 hover:bg-white/15 hover:border-white/40 px-3 py-1.5 rounded-lg text-xs sm:text-sm transition-all cursor-pointer flex flex-col items-start gap-0.5"
                      >
                        <span className="font-semibold text-white">{actor.name}</span>
                        {actor.character && (
                          <span className="text-[11px] text-white/50">{actor.character}</span>
                        )}
                      </button>
                    ))
                  ) : (
                    movie.actors.map((actor, index) => (
                      <Badge
                        key={actor + index}
                        variant="outline"
                        className="max-w-full border-white/20 text-white bg-white/5 px-3 py-1 break-words"
                      >
                        {actor}
                      </Badge>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Saga / Collection Section */}
          {movie.collection?.id ? (
            <CollectionSagaSection collectionId={movie.collection.id} currentMovieId={movie.id} />
          ) : null}

          {/* Torrents Search / Releases */}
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
          />

          <div className="flex items-center gap-2">
            <WishlistButtons
              mode={wishlistMode}
              onToggleClassic={handleToggleClassic}
              onToggleAutoGrab={handleToggleAutoGrab}
            />
          </div>

          {/* Similar and Recommended Movies */}
          <SimilarMediaSection id={movie.id} type="movie" />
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

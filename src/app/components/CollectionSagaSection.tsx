import { useEffect, useState } from 'react';
import { Clapperboard, Heart, Layers, Star } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { toast } from 'sonner';
import { getMovieCollection, TmdbCollectionDetails } from '../services/tmdbService';
import { checkMediaInWishlist, toggleWishlistMedia } from '../services/wishlistService';
import { getTmdbImageUrl } from '../config/tmdb';
import { useI18n } from '../i18n/LanguageProvider';

interface CollectionSagaSectionProps {
  collectionId: number;
  currentMovieId: number;
}

export function CollectionSagaSection({
  collectionId,
  currentMovieId,
}: Readonly<CollectionSagaSectionProps>) {
  const { language } = useI18n();
  const [collection, setCollection] = useState<TmdbCollectionDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [wishlistMap, setWishlistMap] = useState<Record<number, boolean>>({});

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    getMovieCollection(collectionId, language)
      .then(async (data) => {
        if (!isMounted || !data) return;
        setCollection(data);

        // Check wishlist status for all parts in the saga
        const statusMap: Record<number, boolean> = {};
        await Promise.all(
          data.parts.map(async (part) => {
            const inWishlist = await checkMediaInWishlist(part.id, 'movie');
            statusMap[part.id] = inWishlist;
          }),
        );
        if (isMounted) setWishlistMap(statusMap);
      })
      .catch((err) => console.error('Error loading saga collection:', err))
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [collectionId, language]);

  if (isLoading || !collection || collection.parts.length <= 1) {
    return null;
  }

  // Sort parts chronologically by release_date
  const sortedParts = [...collection.parts].sort((a, b) => {
    const dateA = a.release_date ? new Date(a.release_date).getTime() : 0;
    const dateB = b.release_date ? new Date(b.release_date).getTime() : 0;
    return dateA - dateB;
  });

  const handleToggleWishlist = async (partId: number, title: string) => {
    const currentState = Boolean(wishlistMap[partId]);
    try {
      const nextState = await toggleWishlistMedia(partId, 'movie', currentState);
      setWishlistMap((prev) => ({ ...prev, [partId]: nextState }));
      if (nextState) {
        toast.success(`"${title}" ajouté à la wishlist`);
      } else {
        toast.info(`"${title}" retiré de la wishlist`);
      }
    } catch {
      toast.error('Erreur lors de la mise à jour de la wishlist');
    }
  };

  return (
    <section className="space-y-3 pt-4 border-t border-white/10">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-purple-400 shrink-0" />
          <h3 className="text-base sm:text-lg font-semibold text-white truncate">
            {collection.name}
          </h3>
        </div>
        <Badge className="bg-purple-600/20 text-purple-200 border-purple-400/30 text-[11px] shrink-0">
          {sortedParts.length} {language === 'fr' ? 'films' : 'movies'}
        </Badge>
      </div>

      <div className="-mx-4 lg:mx-0 flex overflow-x-auto no-scrollbar scroll-smooth touch-auto py-1 px-4 lg:px-0">
        <div className="flex gap-3">
          {sortedParts.map((part, index) => {
            const isCurrent = part.id === currentMovieId;
            const year = part.release_date ? new Date(part.release_date).getFullYear() : 0;
            const isInWishlist = Boolean(wishlistMap[part.id]);

            return (
              <div
                key={part.id}
                className={`w-[124px] sm:w-[140px] shrink-0 rounded-lg border transition-all overflow-hidden ${
                  isCurrent
                    ? 'bg-purple-900/30 border-purple-500/70 ring-1 ring-purple-400/40'
                    : 'bg-white/5 border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="relative aspect-[2/3] bg-white/5">
                  <Link to={`/movie/${part.id}`} className="block w-full h-full group">
                    {part.poster_path ? (
                      <img
                        src={getTmdbImageUrl(part.poster_path, 'w300')}
                        alt={part.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white/30">
                        <Clapperboard className="w-6 h-6" />
                      </div>
                    )}
                  </Link>

                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono font-semibold text-purple-300 backdrop-blur-xs">
                    #{index + 1}
                  </span>

                  {!isCurrent && (
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => void handleToggleWishlist(part.id, part.title)}
                      className={`absolute top-1.5 right-1.5 h-7 w-7 rounded-full bg-black/65 backdrop-blur-xs ${
                        isInWishlist
                          ? 'text-pink-400 hover:text-pink-300'
                          : 'text-white/75 hover:text-white'
                      }`}
                      title={isInWishlist ? 'Retirer de la wishlist' : 'Ajouter à la wishlist'}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${isInWishlist ? 'fill-pink-400 text-pink-400' : ''}`}
                      />
                    </Button>
                  )}
                </div>

                <Link to={`/movie/${part.id}`} className="block p-2 space-y-0.5">
                  <h4 className="font-medium text-white text-xs leading-tight line-clamp-1">
                    {part.title}
                  </h4>
                  <div className="flex items-center justify-between text-[11px] text-white/55">
                    <span>{year > 0 ? year : 'N/A'}</span>
                    <span className="flex items-center gap-0.5">
                      <Star className="w-3 h-3 fill-yellow-500 text-yellow-500" />
                      {Math.round(part.vote_average * 10) / 10}
                    </span>
                  </div>
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}


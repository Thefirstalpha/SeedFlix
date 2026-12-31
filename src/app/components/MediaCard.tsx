import React, { useState } from 'react';
import { Calendar, Eye, Heart, Star, Tv } from 'lucide-react';
import { Link } from 'react-router';
import type { IndexerAvailabilitySummary } from '../../../common/indexer';
import { useWishlist } from '../context/WishlistContext';
import { useI18n } from '../i18n/LanguageProvider';
import { AvailabilityPosterBadge } from './AvailabilityBadge';
import { MediaPoster } from './MediaPoster';
import { Badge } from './ui/badge';
import { Card, CardContent } from './ui/card';
import { toast } from 'sonner';

export interface MediaCardData {
  id: number;
  title: string;
  year: number;
  rating: number;
  genre: string;
  poster: string;
  isWatched?: boolean;
  availability?: IndexerAvailabilitySummary;
}

interface MediaCardProps {
  item: MediaCardData;
  type: 'movie' | 'series';
  priority?: boolean;
}

export function MediaCard({ item, type, priority = false }: Readonly<MediaCardProps>) {
  const { t, language } = useI18n();
  const { isInWishlist, toggleWishlist } = useWishlist();
  const isSeries = type === 'series';
  const link = isSeries ? `/series/${item.id}` : `/movie/${item.id}`;
  const gradientClass = isSeries
    ? 'from-cyan-900/20 to-slate-900/20'
    : 'from-purple-900/20 to-slate-900/20';
  const badgeClass = isSeries
    ? 'bg-cyan-600/20 text-cyan-200 border-cyan-500/30'
    : 'bg-purple-600/20 text-purple-300 border-purple-500/30';

  const inWishlist = isInWishlist(item.id, type);
  const [isWishlistLoading, setIsWishlistLoading] = useState<boolean>(false);

  const handleWishlistToggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (isWishlistLoading) return;
    setIsWishlistLoading(true);

    try {
      const nextState = await toggleWishlist(item.id, type);
      if (nextState) {
        toast.success(t('common.wishlistAdded', { title: item.title }));
      } else {
        toast.info(t('common.wishlistRemoved', { title: item.title }));
      }
    } catch {
      toast.error(t('common.wishlistUpdateError'));
    } finally {
      setIsWishlistLoading(false);
    }
  };

  return (
    <Link to={link}>
      <Card className="overflow-hidden bg-white/5 border-white/10 hover:bg-white/10 transition-all hover:scale-105 group cursor-pointer gap-0 relative">
        <div className={`aspect-[2/3] overflow-hidden bg-gradient-to-br ${gradientClass} relative`}>
          <MediaPoster
            src={item.poster}
            title={item.title}
            type={type}
            priority={priority}
            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
          />

          {item.isWatched && (
            <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/90 text-white text-[11px] font-medium backdrop-blur-md shadow-md z-10">
              <Eye className="w-3 h-3" />
              {t('common.watched')}
            </span>
          )}

          {item.availability && (
            <AvailabilityPosterBadge availability={item.availability} language={language} />
          )}

          {/* Quick Wishlist Hover Action */}
          <button
            type="button"
            onClick={handleWishlistToggle}
            aria-label={inWishlist ? t('common.wishlistRemove') : t('common.wishlistAdd')}
            title={inWishlist ? t('common.wishlistRemove') : t('common.wishlistAdd')}
            disabled={isWishlistLoading}
            className={`absolute top-2.5 right-2.5 p-2 rounded-full backdrop-blur-md transition-all duration-200 z-10 ${
              inWishlist
                ? 'bg-black/60 text-pink-500 opacity-100 shadow-lg scale-105'
                : 'bg-black/40 text-white/70 hover:text-white hover:bg-black/70 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
            }`}
          >
            <Heart
              className={`w-4 h-4 transition-transform active:scale-125 ${
                inWishlist ? 'fill-pink-500 text-pink-500' : ''
              }`}
            />
          </button>
        </div>
        <CardContent className="p-4 space-y-2">
          <h3 className="font-semibold text-white line-clamp-1">{item.title}</h3>
          <div className="flex items-center gap-2 text-sm text-white/60">
            <Calendar className="w-4 h-4" />
            <span>{item.year > 0 ? item.year : 'N/A'}</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <Star className="w-4 h-4 fill-yellow-500 text-yellow-500" />
              <span className="font-semibold text-white">{item.rating}</span>
            </div>
            <Badge variant="secondary" className={badgeClass}>
              {isSeries && <Tv className="w-3 h-3 mr-1 inline" />}
              {item.genre}
            </Badge>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

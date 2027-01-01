import type React from 'react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useWishlist } from '../context/WishlistContext';
import { useI18n } from '../i18n/LanguageProvider';

export function useWishlistToggle(itemId: number, type: 'movie' | 'series', title: string) {
  const { t } = useI18n();
  const { isInWishlist, toggleWishlist } = useWishlist();
  const inWishlist = isInWishlist(itemId, type);
  const [isWishlistLoading, setIsWishlistLoading] = useState(false);

  const handleWishlistToggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (isWishlistLoading) return;
    setIsWishlistLoading(true);

    try {
      const nextState = await toggleWishlist(itemId, type);
      if (nextState) {
        toast.success(t('common.wishlistAdded', { title }));
      } else {
        toast.info(t('common.wishlistRemoved', { title }));
      }
    } catch {
      toast.error(t('common.wishlistUpdateError'));
    } finally {
      setIsWishlistLoading(false);
    }
  };

  return { inWishlist, isWishlistLoading, handleWishlistToggle };
}

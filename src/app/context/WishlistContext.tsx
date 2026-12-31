import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useRealtime } from './RealtimeContext';
import { getWishlist, toggleWishlistMedia } from '../services/wishlistService';

type MediaKind = 'movie' | 'series';

interface WishlistContextValue {
  isInWishlist: (id: number, type: MediaKind) => boolean;
  toggleWishlist: (id: number, type: MediaKind, autoGrab?: boolean) => Promise<boolean>;
  refreshWishlist: () => Promise<void>;
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

function makeWishlistKey(id: number, type: MediaKind): string {
  return `${type}:${id}`;
}

export function WishlistProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { isAuthenticated, hasPendingSetup } = useAuth();
  const { statusBar } = useRealtime();
  const [wishlistKeys, setWishlistKeys] = useState<Set<string>>(() => new Set());
  const wishlistKeysRef = useRef<Set<string>>(wishlistKeys);
  wishlistKeysRef.current = wishlistKeys;
  const lastStatusBarCountRef = useRef<number | null>(null);

  const refreshWishlist = useCallback(async () => {
    if (!isAuthenticated || hasPendingSetup) {
      setWishlistKeys(new Set());
      return;
    }

    const items = await getWishlist();
    const next = new Set<string>();
    for (const item of items) {
      if (typeof item.tmdb === 'number' && (item.type === 'movie' || item.type === 'series')) {
        next.add(makeWishlistKey(item.tmdb, item.type));
      }
    }
    setWishlistKeys(next);
  }, [isAuthenticated, hasPendingSetup]);

  useEffect(() => {
    if (!isAuthenticated || hasPendingSetup) {
      setWishlistKeys(new Set());
      lastStatusBarCountRef.current = null;
      return;
    }

    void refreshWishlist();

    const handleRefreshRequest = () => {
      void refreshWishlist();
    };
    window.addEventListener('seedflix:wishlist-refresh-request', handleRefreshRequest);
    return () => {
      window.removeEventListener('seedflix:wishlist-refresh-request', handleRefreshRequest);
    };
  }, [isAuthenticated, hasPendingSetup, refreshWishlist]);

  // Keep keys in sync when SSE statusBar reports a different wishlist count (e.g. Auto-Grab removal)
  useEffect(() => {
    if (!isAuthenticated || hasPendingSetup || !statusBar) {
      return;
    }
    const nextCount = statusBar.wishlist;
    if (lastStatusBarCountRef.current !== null && lastStatusBarCountRef.current !== nextCount) {
      void refreshWishlist();
    }
    lastStatusBarCountRef.current = nextCount;
  }, [isAuthenticated, hasPendingSetup, statusBar, refreshWishlist]);

  const isInWishlist = useCallback(
    (id: number, type: MediaKind) => wishlistKeys.has(makeWishlistKey(id, type)),
    [wishlistKeys],
  );

  const toggleWishlist = useCallback(async (id: number, type: MediaKind, autoGrab?: boolean) => {
    const key = makeWishlistKey(id, type);
    const currentlyInWishlist = wishlistKeysRef.current.has(key);

    // Optimistic update
    setWishlistKeys((prev) => {
      const next = new Set(prev);
      if (currentlyInWishlist) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });

    try {
      const nextState = await toggleWishlistMedia(id, type, currentlyInWishlist, autoGrab);
      setWishlistKeys((prev) => {
        const next = new Set(prev);
        if (nextState) {
          next.add(key);
        } else {
          next.delete(key);
        }
        return next;
      });
      return nextState;
    } catch (error) {
      // Rollback on failure
      setWishlistKeys((prev) => {
        const next = new Set(prev);
        if (currentlyInWishlist) {
          next.add(key);
        } else {
          next.delete(key);
        }
        return next;
      });
      throw error;
    }
  }, []);

  const value = useMemo<WishlistContextValue>(
    () => ({
      isInWishlist,
      toggleWishlist,
      refreshWishlist,
    }),
    [isInWishlist, toggleWishlist, refreshWishlist],
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist(): WishlistContextValue {
  const ctx = useContext(WishlistContext);
  if (!ctx) {
    throw new Error('useWishlist must be used within a WishlistProvider');
  }
  return ctx;
}

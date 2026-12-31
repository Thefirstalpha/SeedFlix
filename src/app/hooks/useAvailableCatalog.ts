import { useCallback, useEffect, useRef, useState } from 'react';
import type { AvailabilityCatalogItem } from '../../../common/indexer';
import { getAvailableCatalog } from '../services/availabilityService';

interface UseAvailableCatalogOptions {
  enabled: boolean;
  contentFilter: 'all' | 'movie' | 'series';
  query: string;
  genreFilter: string;
  yearFrom: string;
  yearTo: string;
  minRating: string;
}

export function useAvailableCatalog({
  enabled,
  contentFilter,
  query,
  genreFilter,
  yearFrom,
  yearTo,
  minRating,
}: Readonly<UseAvailableCatalogOptions>) {
  const [items, setItems] = useState<AvailabilityCatalogItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [hasPendingUpdates, setHasPendingUpdates] = useState(false);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const isLoadingMoreRef = useRef(false);

  useEffect(() => {
    const handleAvailabilityUpdate = () => {
      if (enabledRef.current) {
        setHasPendingUpdates(true);
      }
    };
    window.addEventListener('seedflix:availability-updated', handleAvailabilityUpdate);
    return () => {
      window.removeEventListener('seedflix:availability-updated', handleAvailabilityUpdate);
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let isMounted = true;
    setIsLoading(true);
    setHasPendingUpdates(false);
    void getAvailableCatalog({
      type: contentFilter,
      page: 1,
      limit: 24,
      q: query,
      genre: genreFilter,
      yearFrom,
      yearTo,
      minRating,
    })
      .then((res) => {
        if (!isMounted) return;
        setItems(res.items);
        setPage(res.page);
        setTotalPages(res.totalPages);
        setTotal(res.total);
      })
      .catch((error) => {
        console.error('Error loading available catalog:', error);
        if (isMounted) {
          setItems([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [enabled, contentFilter, query, genreFilter, yearFrom, yearTo, minRating, refreshTick]);

  const loadMore = useCallback(async () => {
    if (isLoadingMoreRef.current || isLoadingMore || page >= totalPages) {
      return;
    }
    const nextPage = page + 1;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    try {
      const res = await getAvailableCatalog({
        type: contentFilter,
        page: nextPage,
        limit: 24,
        q: query,
        genre: genreFilter,
        yearFrom,
        yearTo,
        minRating,
      });
      setItems((prev) => {
        const seen = new Set(prev.map((item) => `${item.type}:${item.tmdbId}`));
        const uniqueNew = res.items.filter((item) => !seen.has(`${item.type}:${item.tmdbId}`));
        return [...prev, ...uniqueNew];
      });
      setPage(res.page);
      setTotalPages(res.totalPages);
      setTotal(res.total);
    } catch (error) {
      console.error('Error loading more available catalog:', error);
    } finally {
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, page, totalPages, contentFilter, query, genreFilter, yearFrom, yearTo, minRating]);

  const refresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  return {
    items,
    page,
    totalPages,
    total,
    isLoading,
    isLoadingMore,
    hasPendingUpdates,
    hasMore: page < totalPages,
    loadMore,
    refresh,
  };
}

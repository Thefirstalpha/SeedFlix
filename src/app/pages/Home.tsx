import { useEffect, useMemo, useCallback, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useSearchState } from '../context/SearchStateContext';
import { useI18n } from '../i18n/LanguageProvider';
import { getMovieGenres, getPopularMoviesPage, searchMoviesPage } from '../services/movieService';
import { getPopularSeriesPage, getSeriesGenres, searchSeriesPage } from '../services/seriesService';
import { searchMultiPage } from '../services/tmdbService';
import {
  getTrackerStatuses,
  getTrackerWatched,
  getTrackerWatchlist,
} from '../services/trackerService';
import type {
  TrackerAccountStatus,
  TrackerWatchedMap,
  TrackerWatchlistItem,
} from '../../../common/trackers';
import type {
  AvailabilityBatchItemQuery,
  AvailabilityCatalogItem,
  IndexerAvailabilitySummary,
} from '../../../common/indexer';
import { TMDB_IMAGE_BASE_URL, TMDB_POSTER_SIZE } from '../config/tmdb';
import { getAvailabilityBatch, getAvailableCatalog } from '../services/availabilityService';
import { Button } from '../components/ui/button';
import { HomeSearchBar } from '../components/home/HomeSearchBar';
import { HomeFiltersModal } from '../components/home/HomeFiltersModal';
import { MediaCarouselSection } from '../components/home/MediaCarouselSection';
import { MediaGridSection, GridMediaItem } from '../components/home/MediaGridSection';
import {
  DEFAULT_LANGUAGE_OPTIONS,
  getLanguageLabel,
  toSortedUnique,
  toTmdbOriginalLanguageCode,
  yearToDateBounds,
} from '../utils/homeFilters';

export function Home() {
  const { t, language } = useI18n();
  const { state, updateSearchState } = useSearchState();

  const {
    query,
    debouncedQuery,
    activeSearchQuery,
    popularCacheKey,
    contentFilter,
    trackerFilter,
    viewMode,
    genreFilter,
    languageFilter,
    yearFrom,
    yearTo,
    minRating,
    availabilityFilter,
    filtersOpen,
    searchMultiItems,
    movieGenres,
    recommendedMovies,
    searchMovies,
    moviePage,
    movieTotalPages,
    seriesGenres,
    recommendedSeries,
    searchSeries,
    seriesPage,
    seriesTotalPages,
    isLoadingInitial,
    isLoadingMoreMovies,
    isLoadingMoreSeries,
    isSearching,
    homeScrollY,
    movieCarouselScrollLeft,
    seriesCarouselScrollLeft,
  } = state;

  const lastScrollYRef = useRef(homeScrollY);
  const hasRestoredPageScrollRef = useRef(false);

  const [connectedTrackers, setConnectedTrackers] = useState<TrackerAccountStatus[]>([]);
  const [trackerWatchlist, setTrackerWatchlist] = useState<TrackerWatchlistItem[]>([]);
  const [isLoadingTrackerWatchlist, setIsLoadingTrackerWatchlist] = useState(false);
  const [watchedMap, setWatchedMap] = useState<TrackerWatchedMap>({ movies: [], series: [] });
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, IndexerAvailabilitySummary>>({});
  const [availabilityRefreshTick, setAvailabilityRefreshTick] = useState(0);
  const [availableCatalogRefreshTick, setAvailableCatalogRefreshTick] = useState(0);
  const [hasPendingAvailableUpdates, setHasPendingAvailableUpdates] = useState(false);
  const [availableCatalogItems, setAvailableCatalogItems] = useState<AvailabilityCatalogItem[]>([]);
  const [availableCatalogPage, setAvailableCatalogPage] = useState(1);
  const [availableCatalogTotalPages, setAvailableCatalogTotalPages] = useState(1);
  const [availableCatalogTotal, setAvailableCatalogTotal] = useState(0);
  const [isLoadingAvailableCatalog, setIsLoadingAvailableCatalog] = useState(false);
  const [isLoadingMoreAvailableCatalog, setIsLoadingMoreAvailableCatalog] = useState(false);

  const isAvailableCatalogModeRef = useRef(false);
  const isLoadingMoreAvailableRef = useRef(false);

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const handleAvailabilityUpdate = () => {
      if (isAvailableCatalogModeRef.current) {
        setHasPendingAvailableUpdates(true);
      }
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        setAvailabilityRefreshTick((prev) => prev + 1);
      }, 2500);
    };
    window.addEventListener('seedflix:availability-updated', handleAvailabilityUpdate);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('seedflix:availability-updated', handleAvailabilityUpdate);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    void Promise.all([
      getTrackerStatuses().catch(() => []),
      getTrackerWatched(false).catch(() => ({ movies: [], series: [] })),
    ]).then(([statuses, watched]) => {
      if (!isMounted) return;
      const connected = statuses.filter((s) => s.connected);
      setConnectedTrackers(connected);
      setWatchedMap(watched);
      if (trackerFilter !== 'none' && !connected.some((c) => c.provider === trackerFilter)) {
        updateSearchState({ trackerFilter: 'none' });
      }
    });
    return () => {
      isMounted = false;
    };
  }, [trackerFilter, updateSearchState]);

  const loadTrackerWatchlist = useCallback(
    async (refresh = false) => {
      if (trackerFilter === 'none') {
        setTrackerWatchlist([]);
        return;
      }
      setIsLoadingTrackerWatchlist(true);
      try {
        const items = await getTrackerWatchlist(trackerFilter, language, refresh);
        setTrackerWatchlist(items);
      } catch (error) {
        console.error('Error loading tracker watchlist:', error);
        setTrackerWatchlist([]);
      } finally {
        setIsLoadingTrackerWatchlist(false);
      }
    },
    [trackerFilter, language],
  );

  useEffect(() => {
    void loadTrackerWatchlist(false);
  }, [loadTrackerWatchlist]);

  // Track window vertical scroll position and persist it when leaving Home
  useEffect(() => {
    const handleWindowScroll = () => {
      lastScrollYRef.current = window.scrollY;
    };

    window.addEventListener('scroll', handleWindowScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleWindowScroll);
      updateSearchState({ homeScrollY: lastScrollYRef.current });
    };
  }, [updateSearchState]);

  // Restore vertical scroll position once content is ready
  useEffect(() => {
    if (hasRestoredPageScrollRef.current || isLoadingInitial || isSearching) {
      return;
    }

    hasRestoredPageScrollRef.current = true;
    if (homeScrollY > 0) {
      const targetY = homeScrollY;
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'instant' });
        lastScrollYRef.current = targetY;
      });
    }
  }, [homeScrollY, isLoadingInitial, isSearching]);

  const trimmedQuery = query.trim();
  const hasTypedSearch = trimmedQuery.length > 0;
  const stableSearchQuery = debouncedQuery.trim();
  const hasActiveSearch = activeSearchQuery.length > 0;
  const showMovies = contentFilter !== 'series';
  const showSeries = contentFilter !== 'movie';

  const selectedMovieGenreId = useMemo(() => {
    if (genreFilter === 'all') return undefined;
    return movieGenres.find((genre) => genre.name === genreFilter)?.id;
  }, [genreFilter, movieGenres]);

  const selectedSeriesGenreId = useMemo(() => {
    if (genreFilter === 'all') return undefined;
    return seriesGenres.find((genre) => genre.name === genreFilter)?.id;
  }, [genreFilter, seriesGenres]);

  const ratingThreshold = Number(minRating) || 0;
  const { safeFrom: yearStart, safeTo: yearEnd } = yearToDateBounds(yearFrom, yearTo);
  const selectedOriginalLanguageCode = toTmdbOriginalLanguageCode(languageFilter);

  const popularRequestKey = useMemo(
    () =>
      JSON.stringify({
        language,
        contentFilter,
        selectedMovieGenreId: selectedMovieGenreId ?? null,
        selectedSeriesGenreId: selectedSeriesGenreId ?? null,
        yearStart: yearStart ?? null,
        yearEnd: yearEnd ?? null,
        minRating: ratingThreshold,
        originalLanguage: selectedOriginalLanguageCode ?? null,
      }),
    [
      language,
      contentFilter,
      selectedMovieGenreId,
      selectedSeriesGenreId,
      yearStart,
      yearEnd,
      ratingThreshold,
      selectedOriginalLanguageCode,
    ],
  );

  // Load genres on language change
  useEffect(() => {
    const loadGenres = async () => {
      updateSearchState({ isLoadingGenres: true });
      try {
        const [moviesGenresResponse, seriesGenresResponse] = await Promise.all([
          getMovieGenres(language),
          getSeriesGenres(language),
        ]);
        updateSearchState({
          movieGenres: moviesGenresResponse,
          seriesGenres: seriesGenresResponse,
        });
      } catch (error) {
        console.error('Error loading genres:', error);
      } finally {
        updateSearchState({ isLoadingGenres: false });
      }
    };

    void loadGenres();
  }, [language, updateSearchState]);

  // Debounce query
  useEffect(() => {
    const timer = setTimeout(() => {
      updateSearchState({ debouncedQuery: query });
    }, 300);
    return () => clearTimeout(timer);
  }, [query, updateSearchState]);

  const loadMovieRecommendations = useCallback(async (page = 1, append = false) => {
    if (!showMovies) return;
    try {
      if (page > 1) updateSearchState({ isLoadingMoreMovies: true });
      const response = await getPopularMoviesPage(
        page,
        {
          genreId: selectedMovieGenreId,
          yearFrom: yearStart,
          yearTo: yearEnd,
          minRating: ratingThreshold,
          originalLanguage: selectedOriginalLanguageCode,
        },
        language,
      );
      updateSearchState((prev) => ({
        recommendedMovies: append ? [...prev.recommendedMovies, ...response.movies] : response.movies,
        moviePage: response.page,
        movieTotalPages: response.totalPages,
        isLoadingMoreMovies: false,
      }));
    } catch (error) {
      console.error('Error loading movies:', error);
      updateSearchState({ isLoadingMoreMovies: false });
    }
  }, [showMovies, selectedMovieGenreId, yearStart, yearEnd, ratingThreshold, selectedOriginalLanguageCode, language, updateSearchState]);

  const loadSeriesRecommendations = useCallback(async (page = 1, append = false) => {
    if (!showSeries) return;
    try {
      if (page > 1) updateSearchState({ isLoadingMoreSeries: true });
      const response = await getPopularSeriesPage(
        page,
        {
          genreId: selectedSeriesGenreId,
          yearFrom: yearStart,
          yearTo: yearEnd,
          minRating: ratingThreshold,
          originalLanguage: selectedOriginalLanguageCode,
        },
        language,
      );
      updateSearchState((prev) => ({
        recommendedSeries: append ? [...prev.recommendedSeries, ...response.series] : response.series,
        seriesPage: response.page,
        seriesTotalPages: response.totalPages,
        isLoadingMoreSeries: false,
      }));
    } catch (error) {
      console.error('Error loading series:', error);
      updateSearchState({ isLoadingMoreSeries: false });
    }
  }, [showSeries, selectedSeriesGenreId, yearStart, yearEnd, ratingThreshold, selectedOriginalLanguageCode, language, updateSearchState]);

  const popularFetchIdRef = useRef(0);
  const hasRecommendationsRef = useRef(
    recommendedMovies.length > 0 || recommendedSeries.length > 0,
  );
  hasRecommendationsRef.current =
    recommendedMovies.length > 0 || recommendedSeries.length > 0;
  const isLoadingInitialRef = useRef(isLoadingInitial);
  isLoadingInitialRef.current = isLoadingInitial;

  // Initial & popular recommendations reload
  useEffect(() => {
    if (hasTypedSearch || hasActiveSearch) {
      if (isLoadingInitialRef.current) {
        updateSearchState({ isLoadingInitial: false });
      }
      return;
    }
    if (popularCacheKey === popularRequestKey && hasRecommendationsRef.current) {
      if (isLoadingInitialRef.current) {
        updateSearchState({ isLoadingInitial: false });
      }
      return;
    }

    const fetchId = ++popularFetchIdRef.current;
    updateSearchState({
      isLoadingInitial: true,
      movieCarouselScrollLeft: 0,
      seriesCarouselScrollLeft: 0,
    });

    void Promise.all([
      showMovies ? loadMovieRecommendations(1, false) : Promise.resolve(),
      showSeries ? loadSeriesRecommendations(1, false) : Promise.resolve(),
    ]).finally(() => {
      if (popularFetchIdRef.current === fetchId) {
        updateSearchState({
          isLoadingInitial: false,
          popularCacheKey: popularRequestKey,
        });
      }
    });
  }, [
    hasTypedSearch,
    hasActiveSearch,
    popularCacheKey,
    popularRequestKey,
    showMovies,
    showSeries,
    loadMovieRecommendations,
    loadSeriesRecommendations,
    updateSearchState,
  ]);

  // Execute Search
  useEffect(() => {
    if (!stableSearchQuery) {
      if (activeSearchQuery) {
        updateSearchState({
          activeSearchQuery: '',
          searchMovies: [],
          searchSeries: [],
          searchMultiItems: [],
          isSearching: false,
        });
      }
      return;
    }

    let isMounted = true;
    updateSearchState({ isSearching: true, activeSearchQuery: stableSearchQuery });

    const runSearch = async () => {
      try {
        if (contentFilter === 'all') {
          const res = await searchMultiPage(stableSearchQuery, 1, language);
          if (isMounted) {
            updateSearchState({ searchMultiItems: res.items, isSearching: false });
          }
        } else if (contentFilter === 'movie') {
          const res = await searchMoviesPage(stableSearchQuery, 1, language);
          if (isMounted) {
            updateSearchState({ searchMovies: res.movies, isSearching: false });
          }
        } else {
          const res = await searchSeriesPage(stableSearchQuery, 1, language);
          if (isMounted) {
            updateSearchState({ searchSeries: res.series, isSearching: false });
          }
        }
      } catch (error) {
        console.error('Error running search:', error);
        if (isMounted) updateSearchState({ isSearching: false });
      }
    };

    void runSearch();
    return () => {
      isMounted = false;
    };
  }, [stableSearchQuery, contentFilter, language, activeSearchQuery, updateSearchState]);

  // Combine available genres
  const availableGenres = useMemo(() => {
    const combined = [...movieGenres, ...seriesGenres];
    const unique = new Map<string, number>();
    for (const g of combined) {
      if (!unique.has(g.name)) unique.set(g.name, g.id);
    }
    return Array.from(unique.entries()).map(([name, id]) => ({ id, name }));
  }, [movieGenres, seriesGenres]);

  const availableLanguages = useMemo(() => {
    const langs = new Set(DEFAULT_LANGUAGE_OPTIONS);
    for (const m of recommendedMovies) if (m.language) langs.add(m.language);
    for (const s of recommendedSeries) if (s.language) langs.add(s.language);
    return toSortedUnique(Array.from(langs));
  }, [recommendedMovies, recommendedSeries]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (genreFilter !== 'all') count += 1;
    if (languageFilter !== 'all') count += 1;
    if (yearFrom) count += 1;
    if (yearTo) count += 1;
    if (minRating && minRating !== '0') count += 1;
    if (availabilityFilter !== 'all') count += 1;
    return count;
  }, [genreFilter, languageFilter, yearFrom, yearTo, minRating, availabilityFilter]);

  const resetFilters = () => {
    updateSearchState({
      genreFilter: 'all',
      languageFilter: 'all',
      yearFrom: '',
      yearTo: '',
      minRating: '0',
      availabilityFilter: 'all',
    });
  };

  const isAvailableCatalogMode = availabilityFilter === 'available_only';
  isAvailableCatalogModeRef.current = isAvailableCatalogMode;
  const shouldShowSearchResults = Boolean(hasActiveSearch || isSearching);
  const isTrackerViewActive = trackerFilter !== 'none';

  const watchedMovieSet = useMemo(() => new Set(watchedMap.movies), [watchedMap.movies]);
  const watchedSeriesSet = useMemo(() => new Set(watchedMap.series), [watchedMap.series]);

  const trackerGridItems: GridMediaItem[] = useMemo(() => {
    const normalizedQuery = stableSearchQuery.toLowerCase();
    return trackerWatchlist
      .filter((item) => {
        if (contentFilter !== 'all' && item.type !== contentFilter) return false;
        if (normalizedQuery && !item.title.toLowerCase().includes(normalizedQuery)) return false;
        if (genreFilter !== 'all' && item.genre !== genreFilter) return false;
        if (languageFilter !== 'all' && item.language && item.language !== languageFilter) return false;
        if (yearStart && item.year > 0 && item.year < yearStart) return false;
        if (yearEnd && item.year > 0 && item.year > yearEnd) return false;
        if (ratingThreshold > 0 && item.rating < ratingThreshold) return false;
        return true;
      })
      .map((item) => ({
        type: item.type,
        data: {
          id: item.tmdbId,
          title: item.title,
          year: item.year,
          rating: item.rating,
          genre: item.genre,
          poster: item.poster,
          isWatched:
            item.type === 'movie'
              ? watchedMovieSet.has(item.tmdbId)
              : watchedSeriesSet.has(item.tmdbId),
          availability: availabilityMap[`${item.type}:${item.tmdbId}`],
        },
      }));
  }, [
    trackerWatchlist,
    contentFilter,
    stableSearchQuery,
    genreFilter,
    languageFilter,
    yearStart,
    yearEnd,
    ratingThreshold,
    watchedMovieSet,
    watchedSeriesSet,
    availabilityMap,
  ]);

  const activeTrackerName = useMemo(
    () => connectedTrackers.find((t) => t.provider === trackerFilter)?.name || trackerFilter,
    [connectedTrackers, trackerFilter],
  );

  useEffect(() => {
    let isMounted = true;
    const queries: AvailabilityBatchItemQuery[] = [
      ...recommendedMovies.map((m) => ({ type: 'movie' as const, tmdbId: m.id })),
      ...recommendedSeries.map((s) => ({ type: 'series' as const, tmdbId: s.id })),
      ...searchMultiItems.map((i) => ({ type: i.type, tmdbId: i.data.id })),
      ...searchMovies.map((m) => ({ type: 'movie' as const, tmdbId: m.id })),
      ...searchSeries.map((s) => ({ type: 'series' as const, tmdbId: s.id })),
      ...trackerWatchlist.map((w) => ({ type: w.type, tmdbId: w.tmdbId })),
    ];

    const deduped = Array.from(
      new Map(queries.map((q) => [`${q.type}:${q.tmdbId}`, q])).values(),
    );

    if (deduped.length === 0) {
      return;
    }

    const chunks: AvailabilityBatchItemQuery[][] = [];
    for (let i = 0; i < deduped.length; i += 200) {
      chunks.push(deduped.slice(i, i + 200));
    }

    void Promise.all(chunks.map((chunk) => getAvailabilityBatch(chunk))).then((results) => {
      if (!isMounted) return;
      const merged: Record<string, IndexerAvailabilitySummary> = {};
      for (const part of results) {
        Object.assign(merged, part);
      }
      setAvailabilityMap(merged);
    });

    return () => {
      isMounted = false;
    };
  }, [
    recommendedMovies,
    recommendedSeries,
    searchMultiItems,
    searchMovies,
    searchSeries,
    trackerWatchlist,
    availabilityRefreshTick,
  ]);

  useEffect(() => {
    if (!isAvailableCatalogMode || isTrackerViewActive) {
      return;
    }

    let isMounted = true;
    setIsLoadingAvailableCatalog(true);
    setHasPendingAvailableUpdates(false);
    void getAvailableCatalog({
      type: contentFilter,
      page: 1,
      limit: 24,
      q: stableSearchQuery,
      genre: genreFilter,
      yearFrom,
      yearTo,
      minRating,
    })
      .then((res) => {
        if (!isMounted) return;
        setAvailableCatalogItems(res.items);
        setAvailableCatalogPage(res.page);
        setAvailableCatalogTotalPages(res.totalPages);
        setAvailableCatalogTotal(res.total);
      })
      .catch((error) => {
        console.error('Error loading available catalog:', error);
        if (isMounted) {
          setAvailableCatalogItems([]);
          setAvailableCatalogTotal(0);
        }
      })
      .finally(() => {
        if (isMounted) setIsLoadingAvailableCatalog(false);
      });

    return () => {
      isMounted = false;
    };
  }, [
    isAvailableCatalogMode,
    isTrackerViewActive,
    contentFilter,
    stableSearchQuery,
    genreFilter,
    yearFrom,
    yearTo,
    minRating,
    availableCatalogRefreshTick,
  ]);

  const loadMoreAvailableCatalog = useCallback(async () => {
    if (
      isLoadingMoreAvailableRef.current ||
      isLoadingMoreAvailableCatalog ||
      availableCatalogPage >= availableCatalogTotalPages
    ) {
      return;
    }
    const nextPage = availableCatalogPage + 1;
    isLoadingMoreAvailableRef.current = true;
    setIsLoadingMoreAvailableCatalog(true);
    try {
      const res = await getAvailableCatalog({
        type: contentFilter,
        page: nextPage,
        limit: 24,
        q: stableSearchQuery,
        genre: genreFilter,
        yearFrom,
        yearTo,
        minRating,
      });
      setAvailableCatalogItems((prev) => {
        const seen = new Set(prev.map((item) => `${item.type}:${item.tmdbId}`));
        const uniqueNew = res.items.filter((item) => !seen.has(`${item.type}:${item.tmdbId}`));
        return [...prev, ...uniqueNew];
      });
      setAvailableCatalogPage(res.page);
      setAvailableCatalogTotalPages(res.totalPages);
      setAvailableCatalogTotal(res.total);
    } catch (error) {
      console.error('Error loading more available catalog:', error);
    } finally {
      isLoadingMoreAvailableRef.current = false;
      setIsLoadingMoreAvailableCatalog(false);
    }
  }, [
    isLoadingMoreAvailableCatalog,
    availableCatalogPage,
    availableCatalogTotalPages,
    contentFilter,
    stableSearchQuery,
    genreFilter,
    yearFrom,
    yearTo,
    minRating,
  ]);

  const availableCatalogGridItems: GridMediaItem[] = useMemo(
    () =>
      availableCatalogItems.map((item) => ({
        type: item.type,
        data: {
          id: item.tmdbId,
          title: item.title,
          year: item.year,
          rating: item.rating,
          genre: item.genres[0] || (item.type === 'series' ? t('home.seriesBadge') : t('home.movieBadge')),
          poster: item.posterPath ? `${TMDB_IMAGE_BASE_URL}/${TMDB_POSTER_SIZE}${item.posterPath}` : '',
          isWatched:
            item.type === 'movie'
              ? watchedMovieSet.has(item.tmdbId)
              : watchedSeriesSet.has(item.tmdbId),
          availability: item.availability,
        },
      })),
    [availableCatalogItems, watchedMovieSet, watchedSeriesSet, t],
  );

  const shouldHideUnavailable = availabilityFilter === 'hide_unavailable';

  const decoratedMovies = useMemo(
    () =>
      recommendedMovies
        .map((m) => ({
          ...m,
          isWatched: watchedMovieSet.has(m.id),
          availability: availabilityMap[`movie:${m.id}`],
        }))
        .filter((m) => !shouldHideUnavailable || m.availability?.status !== 'unavailable'),
    [recommendedMovies, watchedMovieSet, availabilityMap, shouldHideUnavailable],
  );

  const decoratedSeries = useMemo(
    () =>
      recommendedSeries
        .map((s) => ({
          ...s,
          isWatched: watchedSeriesSet.has(s.id),
          availability: availabilityMap[`series:${s.id}`],
        }))
        .filter((s) => !shouldHideUnavailable || s.availability?.status !== 'unavailable'),
    [recommendedSeries, watchedSeriesSet, availabilityMap, shouldHideUnavailable],
  );

  // Search Results formatters
  const gridItems: GridMediaItem[] = useMemo(() => {
    let base: GridMediaItem[];
    if (contentFilter === 'all') {
      base = searchMultiItems.map((item) => ({
        type: item.type,
        data: {
          ...item.data,
          isWatched:
            item.type === 'movie'
              ? watchedMovieSet.has(item.data.id)
              : watchedSeriesSet.has(item.data.id),
          availability: availabilityMap[`${item.type}:${item.data.id}`],
        },
      }));
    } else if (contentFilter === 'movie') {
      base = searchMovies.map((m) => ({
        type: 'movie' as const,
        data: {
          ...m,
          isWatched: watchedMovieSet.has(m.id),
          availability: availabilityMap[`movie:${m.id}`],
        },
      }));
    } else {
      base = searchSeries.map((s) => ({
        type: 'series' as const,
        data: {
          ...s,
          isWatched: watchedSeriesSet.has(s.id),
          availability: availabilityMap[`series:${s.id}`],
        },
      }));
    }

    return shouldHideUnavailable
      ? base.filter((item) => item.data.availability?.status !== 'unavailable')
      : base;
  }, [
    contentFilter,
    searchMultiItems,
    searchMovies,
    searchSeries,
    watchedMovieSet,
    watchedSeriesSet,
    availabilityMap,
    shouldHideUnavailable,
  ]);

  // Infinite scroll trigger for carousels
  const handleCarouselScroll = (type: 'movie' | 'series', container: HTMLDivElement) => {
    const isNearEnd = container.scrollLeft + container.clientWidth >= container.scrollWidth - 300;
    if (!isNearEnd) return;

    if (type === 'movie' && !isLoadingMoreMovies && moviePage < movieTotalPages) {
      void loadMovieRecommendations(moviePage + 1, true);
    } else if (type === 'series' && !isLoadingMoreSeries && seriesPage < seriesTotalPages) {
      void loadSeriesRecommendations(seriesPage + 1, true);
    }
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Search Bar & View/Filter Toggles */}
      <HomeSearchBar
        query={query}
        onQueryChange={(val) => updateSearchState({ query: val })}
        onClearQuery={() => updateSearchState({ query: '', debouncedQuery: '', activeSearchQuery: '' })}
        filtersOpen={filtersOpen}
        onToggleFilters={() => updateSearchState({ filtersOpen: !filtersOpen })}
        activeFilterCount={activeFilterCount}
        contentFilter={contentFilter}
        onContentFilterChange={(filter) => updateSearchState({ contentFilter: filter })}
        viewMode={viewMode}
        onViewModeChange={(mode) => updateSearchState({ viewMode: mode })}
        availabilityFilter={availabilityFilter}
        onAvailabilityChange={(mode) => updateSearchState({ availabilityFilter: mode })}
        connectedTrackers={connectedTrackers}
        trackerFilter={trackerFilter}
        onTrackerFilterChange={(filter) => updateSearchState({ trackerFilter: filter })}
      />

      {/* Filter Modal / Panel */}
      <HomeFiltersModal
        isOpen={filtersOpen}
        genreFilter={genreFilter}
        onGenreChange={(genre) => updateSearchState({ genreFilter: genre })}
        availableGenres={availableGenres}
        languageFilter={languageFilter}
        onLanguageChange={(lang) => updateSearchState({ languageFilter: lang })}
        availableLanguages={availableLanguages}
        getLanguageLabel={getLanguageLabel}
        yearFrom={yearFrom}
        onYearFromChange={(val) => updateSearchState({ yearFrom: val })}
        yearTo={yearTo}
        onYearToChange={(val) => updateSearchState({ yearTo: val })}
        minRating={minRating}
        onMinRatingChange={(val) => updateSearchState({ minRating: val })}
        availabilityFilter={availabilityFilter}
        onAvailabilityChange={(mode) => updateSearchState({ availabilityFilter: mode })}
        activeFilterCount={activeFilterCount}
        onResetFilters={resetFilters}
      />

      {/* Tracker Watchlist View OR Search Results OR Popular Discovery */}
      {isTrackerViewActive && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-2xl font-semibold text-white">
              {t('home.trackerWatchlistTitle', { provider: activeTrackerName })}
              {!isLoadingTrackerWatchlist && (
                <span className="ml-2 text-sm font-normal text-white/50">
                  ({trackerGridItems.length})
                </span>
              )}
            </h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadTrackerWatchlist(true)}
              disabled={isLoadingTrackerWatchlist}
              className="border-white/15 bg-white/5 text-white hover:bg-white/10 gap-2"
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoadingTrackerWatchlist ? 'animate-spin' : ''}`}
              />
              {t('common.refresh') || 'Actualiser'}
            </Button>
          </div>
          <MediaGridSection
            items={trackerGridItems}
            viewMode={viewMode}
            isLoading={isLoadingTrackerWatchlist}
            showTypeBadge={contentFilter === 'all'}
            emptyMessage={t('home.noTrackerWatchlist')}
          />
        </div>
      )}

      {!isTrackerViewActive && isAvailableCatalogMode && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-2xl font-semibold text-white">
              {language === 'fr' ? 'Disponibles sur l’indexer' : 'Available on indexer'}
              {!isLoadingAvailableCatalog && (
                <span className="ml-2 text-sm font-normal text-white/50">
                  ({availableCatalogTotal})
                </span>
              )}
            </h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAvailableCatalogRefreshTick((prev) => prev + 1)}
              disabled={isLoadingAvailableCatalog}
              className={`gap-2 ${
                hasPendingAvailableUpdates
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-white/15 bg-white/5 text-white hover:bg-white/10'
              }`}
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoadingAvailableCatalog ? 'animate-spin' : ''}`}
              />
              {t('common.refresh')}
              {hasPendingAvailableUpdates && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              )}
            </Button>
          </div>
          <MediaGridSection
            items={availableCatalogGridItems}
            viewMode={viewMode}
            isLoading={isLoadingAvailableCatalog}
            showTypeBadge={contentFilter === 'all'}
            hasMore={availableCatalogPage < availableCatalogTotalPages}
            onLoadMore={() => void loadMoreAvailableCatalog()}
            isLoadingMore={isLoadingMoreAvailableCatalog}
            emptyMessage={
              language === 'fr'
                ? 'Aucun média disponible en cache pour ces filtres'
                : 'No cached available media matches these filters'
            }
          />
        </div>
      )}

      {!isTrackerViewActive && !isAvailableCatalogMode && shouldShowSearchResults && (
        <MediaGridSection
          items={gridItems}
          viewMode={viewMode}
          isLoading={isSearching}
          showTypeBadge={contentFilter === 'all'}
          emptyMessage={t('home.noResults')}
        />
      )}

      {!isTrackerViewActive && !isAvailableCatalogMode && !shouldShowSearchResults && (
        /* Popular Discovery Carousels */
        <div className="space-y-10">
          {showMovies && (
            <MediaCarouselSection
              title={t('home.popularMovies')}
              items={decoratedMovies}
              type="movie"
              viewMode={viewMode}
              isLoading={isLoadingInitial}
              emptyMessage={t('home.noMoviesMatch')}
              initialScrollLeft={movieCarouselScrollLeft}
              onScrollPositionChange={(scrollLeft) => updateSearchState({ movieCarouselScrollLeft: scrollLeft })}
              onScrollThreshold={(container) => handleCarouselScroll('movie', container)}
            />
          )}

          {showSeries && (
            <MediaCarouselSection
              title={t('home.popularSeries')}
              items={decoratedSeries}
              type="series"
              viewMode={viewMode}
              isLoading={isLoadingInitial}
              emptyMessage={t('home.noSeriesMatch')}
              initialScrollLeft={seriesCarouselScrollLeft}
              onScrollPositionChange={(scrollLeft) => updateSearchState({ seriesCarouselScrollLeft: scrollLeft })}
              onScrollThreshold={(container) => handleCarouselScroll('series', container)}
            />
          )}
        </div>
      )}
    </div>
  );
}

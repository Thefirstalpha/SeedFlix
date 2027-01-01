import { IndexerMovieResult, IndexerSeriesResult } from '../../common/indexer';
import { IndexerSettings } from '../../common/settings';
import { WishListItem } from '../../common/wishlist';
import { getUsers } from './auth';
import { readStore, runInTransaction } from './db';
import { ErrorCode } from './errors';
import { messages } from './i18n';
import { addNotification } from './notification';
import { readGlobalConfig } from './setting';
import { buildDetailsRequest, proxyTmdb, TmdbType } from './tmdb';
import { checkTorznabConnection, rssTorznab, searchTorznab } from './torznab';
import { getUser, updateUser } from './user';
import { getWishlist } from './wishlist';
import {
  computeIndexerScope,
  findTmdbIdByTitleAndYear,
  getAvailabilityEntry,
  getMappedTmdbId,
  hasAvailabilityMetadata,
  mergeRssAvailabilityResults,
  normalizeImdbId,
  recordAvailabilityFromResults,
  saveImdbTmdbMapping,
  type AvailabilityTmdbMetadata,
} from './availabilityCache';
import { emitToAllUsers } from './events';
import {
  extractEpisodeNumber,
  extractLanguage,
  extractQuality,
  extractSeasonNumber,
  extractSource,
  matchesIndexerFilters,
  normalizeLanguage,
  normalizeQuality,
  parseMovieIndexerResponse,
  parseSeriesIndexerResponse,
  sortByBestRelease,
} from './indexerParsing';

export {
  extractEpisodeNumber,
  extractLanguage,
  extractQuality,
  extractSeasonNumber,
  extractSource,
  matchesIndexerFilters,
  normalizeLanguage,
  normalizeQuality,
};

export function getIndexerSettings(userId: number): IndexerSettings | null {
  const raw = getUser(userId)?.settings?.indexer || null;
  if (!raw) {
    return null;
  }
  return {
    url: String(raw.url || ''),
    token: raw.token !== undefined && raw.token !== null ? String(raw.token) : null,
    qualities: Array.isArray(raw.qualities) ? raw.qualities.map(String) : [],
    languages: Array.isArray(raw.languages) ? raw.languages.map(String) : [],
    autoDownload: Boolean(raw.autoDownload),
    minSeeders:
      raw.minSeeders !== undefined && raw.minSeeders !== null ? Number(raw.minSeeders) : null,
    minSizeMb: raw.minSizeMb !== undefined && raw.minSizeMb !== null ? Number(raw.minSizeMb) : null,
    maxSizeMb: raw.maxSizeMb !== undefined && raw.maxSizeMb !== null ? Number(raw.maxSizeMb) : null,
    excludedKeywords: Array.isArray(raw.excludedKeywords)
      ? raw.excludedKeywords.map((k) => String(k).trim()).filter(Boolean)
      : [],
    prefetchEnabled: Boolean(raw.prefetchEnabled),
    prefetchIntervalSeconds:
      raw.prefetchIntervalSeconds !== undefined && raw.prefetchIntervalSeconds !== null
        ? Number(raw.prefetchIntervalSeconds)
        : null,
    prefetchDailyLimit:
      raw.prefetchDailyLimit !== undefined && raw.prefetchDailyLimit !== null
        ? Number(raw.prefetchDailyLimit)
        : null,
    prefetchMediaTypes: Array.isArray(raw.prefetchMediaTypes)
      ? raw.prefetchMediaTypes
          .map(String)
          .filter((t): t is 'movie' | 'series' => t === 'movie' || t === 'series')
      : ['movie', 'series'],
    prefetchSearchKeywords: Array.isArray(raw.prefetchSearchKeywords)
      ? raw.prefetchSearchKeywords.map((k) => String(k).trim()).filter(Boolean)
      : [],
  };
}

export async function configureIndexer(userId: number, settings: IndexerSettings) {
  const currentSettings = getIndexerSettings(userId);
  const effectiveToken =
    settings.token && settings.token.trim() && !settings.token.includes('•')
      ? settings.token.trim()
      : currentSettings?.token || '';

  const effectiveSettings: IndexerSettings = {
    ...settings,
    token: effectiveToken,
  };

  await checkTorznabConnection(effectiveSettings).catch((error) => {
    throw new ErrorCode(`Failed to connect to Indexer: ${error.message}`);
  });
  const user = getUser(userId);
  if (!user) {
    throw new Error('User not found');
  }
  user.settings.indexer = effectiveSettings;
  updateUser(user);
}

function normalizeTitleTokens(value: string): string[] {
  return value
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2);
}

function isRecoverableTorznabSearchError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /Torznab error:\s*20[123]\b/i.test(message);
}

function filterTmdbSearchResults<T extends { title: string; tmdbId?: string | null }>(
  results: T[],
  tmdbId: number,
  candidateTitles: string[],
): T[] {
  if (results.length === 0) return [];

  const targetId = String(tmdbId);
  const withTmdbId = results.filter((item) => Boolean(item.tmdbId));

  if (withTmdbId.length > 0) {
    const hasExactIdMatch = withTmdbId.some((item) => String(item.tmdbId) === targetId);
    return hasExactIdMatch
      ? results.filter((item) => !item.tmdbId || String(item.tmdbId) === targetId)
      : [];
  }

  // No tmdbid attribute returned by indexer: guard against unfiltered RSS dumps
  const titleTokens = new Set(candidateTitles.flatMap(normalizeTitleTokens));
  if (titleTokens.size === 0) return results;

  const hasRelevantTitle = results.some((item) =>
    normalizeTitleTokens(item.title).some((token) => titleTokens.has(token)),
  );
  return hasRelevantTitle ? results : [];
}

function buildUniqueSearchTitles(primary?: string, fallback?: string): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];
  for (const raw of [primary, fallback]) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    titles.push(trimmed);
  }
  return titles;
}

function matchesTorznabMediaCategory(
  categories: string[] | undefined,
  torznabType: 'movie' | 'tvsearch',
): boolean {
  if (!Array.isArray(categories) || categories.length === 0) return true;
  const standardIds = categories
    .map((c) => Number(c))
    .filter((n) => Number.isInteger(n) && n >= 1000 && n < 10000);
  if (standardIds.length === 0) return true;

  const expectedRangeStart = torznabType === 'movie' ? 2000 : 5000;
  return standardIds.some((n) => n >= expectedRangeStart && n < expectedRangeStart + 1000);
}

async function searchTorznabWithFallback<
  T extends { title: string; tmdbId?: string | null; categories?: string[] },
>(params: {
  settings: IndexerSettings;
  torznabType: 'movie' | 'tvsearch';
  tmdbId: number;
  candidateTitles: string[];
  limit: number;
  offset: number;
  season?: string | number;
  parse: (xmlBody: unknown) => Promise<T[]>;
}): Promise<T[]> {
  const { settings, torznabType, tmdbId, candidateTitles, limit, offset, season, parse } = params;
  const cat = torznabType === 'movie' ? '2000' : '5000';
  const filterByCategory = (items: T[]) =>
    items.filter((item) => matchesTorznabMediaCategory(item.categories, torznabType));

  try {
    const tmdbResponse = await searchTorznab(settings, undefined, tmdbId, limit, offset, {
      type: torznabType,
      season,
      cat,
    });
    const tmdbResults = filterByCategory(
      filterTmdbSearchResults(await parse(tmdbResponse), tmdbId, candidateTitles),
    );
    if (tmdbResults.length > 0) {
      return tmdbResults;
    }
  } catch (error) {
    if (!isRecoverableTorznabSearchError(error)) {
      throw error;
    }
  }

  const seasonSuffix = season !== undefined ? ` ${String(season).padStart(2, '0')}` : '';
  for (const title of candidateTitles) {
    const response = await searchTorznab(
      settings,
      `${title}${seasonSuffix}`,
      undefined,
      limit,
      offset,
      { type: 'search', cat },
    );
    const parsed = filterByCategory(await parse(response));
    if (parsed.length > 0) {
      return parsed;
    }
  }

  return [];
}

export async function searchMovieIndexer(
  userId: number,
  movieId: number,
  limit = 100,
  offset = 0,
): Promise<IndexerMovieResult[]> {
  const settings = getIndexerSettings(userId);
  if (!settings) {
    throw new ErrorCode('Indexer settings not found');
  }

  const request = buildDetailsRequest(TmdbType.movie, movieId, {});
  const movie = await proxyTmdb(request.path, request.query);
  if (!movie?.id) {
    throw new ErrorCode('Movie not found in TMDB');
  }

  const candidateTitles = buildUniqueSearchTitles(movie.title, movie.original_title);
  const results = await searchTorznabWithFallback({
    settings,
    torznabType: 'movie',
    tmdbId: movieId,
    candidateTitles,
    limit,
    offset,
    parse: parseMovieIndexerResponse,
  });

  const releaseYear = movie.release_date ? Number(String(movie.release_date).slice(0, 4)) : null;
  const genres = Array.isArray(movie.genres)
    ? movie.genres
        .map((g: { name?: string }) => g?.name)
        .filter((n: unknown): n is string => Boolean(n))
    : undefined;
  recordAvailabilityFromResults({
    indexerUrl: settings.url,
    mediaType: 'movie',
    tmdbId: movieId,
    results,
    source: 'manual_search',
    tmdbMeta: {
      title: movie.title || movie.original_title || null,
      posterPath: movie.poster_path || null,
      releaseYear: Number.isFinite(releaseYear) ? releaseYear : null,
      voteAverage: typeof movie.vote_average === 'number' ? movie.vote_average : null,
      genres,
    },
  });

  return results;
}

export async function searchSeriesIndexer(
  userId: number,
  seriesId: number,
  limit = 100,
  offset = 0,
  season?: string | number,
): Promise<IndexerSeriesResult[]> {
  const settings = getIndexerSettings(userId);
  if (!settings) {
    throw new ErrorCode('Indexer settings not found');
  }

  const request = buildDetailsRequest(TmdbType.series, seriesId, {});
  const series = await proxyTmdb(request.path, request.query);
  if (!series?.id) {
    throw new ErrorCode('Series not found in TMDB');
  }

  const candidateTitles = buildUniqueSearchTitles(series.name, series.original_name);
  const results = await searchTorznabWithFallback({
    settings,
    torznabType: 'tvsearch',
    tmdbId: seriesId,
    candidateTitles,
    limit,
    offset,
    season,
    parse: parseSeriesIndexerResponse,
  });

  if (season === undefined || !getAvailabilityEntry(settings.url, 'series', seriesId)) {
    const releaseYear = series.first_air_date
      ? Number(String(series.first_air_date).slice(0, 4))
      : null;
    const genres = Array.isArray(series.genres)
      ? series.genres
          .map((g: { name?: string }) => g?.name)
          .filter((n: unknown): n is string => Boolean(n))
      : undefined;
    recordAvailabilityFromResults({
      indexerUrl: settings.url,
      mediaType: 'series',
      tmdbId: seriesId,
      results,
      source: 'manual_search',
      tmdbMeta: {
        title: series.name || series.original_name || null,
        posterPath: series.poster_path || null,
        releaseYear: Number.isFinite(releaseYear) ? releaseYear : null,
        voteAverage: typeof series.vote_average === 'number' ? series.vote_average : null,
        genres,
      },
    });
  }

  return results;
}

export async function getLastSeries(
  userId: number,
  limit = 100,
  offset = 0,
  query?: string,
): Promise<IndexerSeriesResult[]> {
  const settings = getIndexerSettings(userId);
  if (!settings) {
    throw new ErrorCode('Indexer settings not found');
  }

  const response = await rssTorznab(settings, 'tvsearch', limit, offset, query);
  return await parseSeriesIndexerResponse(response);
}

export async function getLastMovies(
  userId: number,
  limit = 100,
  offset = 0,
  query?: string,
): Promise<IndexerMovieResult[]> {
  const settings = getIndexerSettings(userId);
  if (!settings) {
    throw new ErrorCode('Indexer settings not found');
  }

  const response = await rssTorznab(settings, 'movie', limit, offset, query);
  return await parseMovieIndexerResponse(response);
}

export async function getMoviesIndexerResult(userId: number): Promise<IndexerMovieResult[]> {
  const moviesResult = readStore('indexer-movie-result', userId) || [];
  return moviesResult as IndexerMovieResult[];
}
export async function getSeriesIndexerResult(userId: number): Promise<IndexerSeriesResult[]> {
  const seriesResult = readStore('indexer-series-result', userId) || [];
  return seriesResult as IndexerSeriesResult[];
}

export async function rejectIndexerResultByGuid(userId: number, guid: string): Promise<void> {
  const moviesResult: IndexerMovieResult[] = (readStore('indexer-movie-result', userId) ||
    []) as IndexerMovieResult[];
  const seriesResult: IndexerSeriesResult[] = (readStore('indexer-series-result', userId) ||
    []) as IndexerSeriesResult[];

  const rejectedMovie = moviesResult.find((m) => m.guid === guid);
  const rejectedSeries = seriesResult.find((s) => s.guid === guid);

  const filteredMovies = moviesResult.filter((m) => m.guid !== guid);
  const filteredSeries = seriesResult.filter((s) => s.guid !== guid);

  const blacklist: string[] = (readStore('indexer-blacklist', userId) || []) as string[];
  if (rejectedMovie) {
    blacklist.push(`movie:${rejectedMovie.tmdbId}:${guid}`);
  } else if (rejectedSeries) {
    blacklist.push(`series:${rejectedSeries.tmdbId}:${guid}`);
  } else {
    blacklist.push(`unknown:${guid}`);
  }

  runInTransaction(({ writeStore }) => {
    writeStore('indexer-movie-result', userId, filteredMovies);
    writeStore('indexer-series-result', userId, filteredSeries);
    writeStore('indexer-blacklist', userId, blacklist);
  });
}

export async function rejectAllIndexerResultsByGuids(
  userId: number,
  guids: string[],
): Promise<void> {
  for (const guid of guids) {
    await rejectIndexerResultByGuid(userId, guid);
  }
}

export async function extractWishlistItemsFromIndexerResults(
  wishlist: WishListItem[],
  indexerMovies: IndexerMovieResult[],
  indexerSeries: IndexerSeriesResult[],
  settings?: IndexerSettings | null,
): Promise<{ movies: IndexerMovieResult[]; series: IndexerSeriesResult[] }> {
  const moviesFounds: IndexerMovieResult[] = [];
  const seriesFounds: IndexerSeriesResult[] = [];

  for (const item of wishlist) {
    if (item.type === 'movie') {
      const founds = indexerMovies.filter((m) => {
        if (String(m.tmdbId) !== String(item.tmdb)) return false;
        if (!matchesIndexerFilters(m, settings)) return false;
        return true;
      });
      for (const found of founds) {
        moviesFounds.push({
          ...found,
          matchedWishlist: {
            tmdbId: item.tmdb,
            type: 'movie',
            autoGrab: Boolean(item.autoGrab),
          },
        });
      }
    } else if (item.type === 'series') {
      const founds = indexerSeries.filter((s) => {
        if (String(s.tmdbId) !== String(item.tmdb)) return false;
        if (!matchesIndexerFilters(s, settings)) return false;
        if (item.all_seasons === true) return true;
        const targetSeason = s.seasonNumber || 1;
        const seasonConfig = item.seasons?.[targetSeason];
        if (!seasonConfig) return false;
        if (seasonConfig.all_episodes === true) return true;
        return (
          s.episodeNumber !== undefined &&
          s.episodeNumber !== null &&
          seasonConfig.episodes.includes(s.episodeNumber)
        );
      });

      for (const found of founds) {
        const isEntireSeason = !found.episodeNumber && Boolean(found.seasonNumber);
        const isAllSeasons = !found.seasonNumber && !found.episodeNumber;
        const targetSeason = found.seasonNumber || 1;
        const seasonConfig = item.seasons?.[targetSeason];

        let isAutoGrab = false;
        if (item.all_seasons) {
          isAutoGrab = Boolean(item.autoGrab);
        } else if (seasonConfig) {
          if (found.episodeNumber !== undefined && found.episodeNumber !== null) {
            isAutoGrab = Boolean(
              seasonConfig.autoGrab ||
              seasonConfig.autoGrabEpisodes?.includes(found.episodeNumber) ||
              item.autoGrab,
            );
          } else {
            // Pack saison complet
            isAutoGrab = Boolean(seasonConfig.autoGrab || item.autoGrab);
          }
        } else {
          isAutoGrab = Boolean(item.autoGrab);
        }

        seriesFounds.push({
          ...found,
          matchedWishlist: {
            tmdbId: item.tmdb,
            type: 'series',
            seasonNumber: found.seasonNumber ?? undefined,
            episodeNumber: found.episodeNumber ?? undefined,
            isEntireSeason,
            isAllSeasons,
            autoGrab: isAutoGrab,
          },
        });
      }
    }
  }
  return { movies: moviesFounds, series: seriesFounds };
}

export function purgeIndexerResultsForMedia(
  userId: number,
  tmdbId: number,
  type: 'movie' | 'series',
  seasonNumber?: number,
  episodeNumber?: number,
  downloadedGuid?: string,
): void {
  runInTransaction(({ writeStore }) => {
    const moviesResult = (readStore('indexer-movie-result', userId) || []) as IndexerMovieResult[];
    const seriesResult = (readStore('indexer-series-result', userId) ||
      []) as IndexerSeriesResult[];
    const blacklist = (readStore('indexer-blacklist', userId) || []) as string[];

    const newBlacklist = new Set(blacklist);

    if (downloadedGuid) {
      newBlacklist.add(`${type}:${tmdbId}:${downloadedGuid}`);
    }

    if (type === 'movie') {
      const remainingMovies: IndexerMovieResult[] = [];
      for (const m of moviesResult) {
        if (Number(m.tmdbId) === tmdbId || m.guid === downloadedGuid) {
          if (m.guid) newBlacklist.add(`movie:${tmdbId}:${m.guid}`);
        } else {
          remainingMovies.push(m);
        }
      }
      writeStore('indexer-movie-result', userId, remainingMovies);
    } else {
      const remainingSeries: IndexerSeriesResult[] = [];
      for (const s of seriesResult) {
        const matchesTmdb = Number(s.tmdbId) === tmdbId;
        const matchesSeason = seasonNumber === undefined || s.seasonNumber === seasonNumber;
        const matchesEpisode = episodeNumber === undefined || s.episodeNumber === episodeNumber;
        const isDownloaded = s.guid === downloadedGuid;

        if (isDownloaded || (matchesTmdb && matchesSeason && matchesEpisode)) {
          if (s.guid) newBlacklist.add(`series:${tmdbId}:${s.guid}`);
        } else {
          remainingSeries.push(s);
        }
      }
      writeStore('indexer-series-result', userId, remainingSeries);
    }

    writeStore('indexer-blacklist', userId, Array.from(newBlacklist));
  });
}

export function resetIndexerStateForMedia(
  userId: number,
  tmdbId: number,
  type?: 'movie' | 'series',
  seasonNumber?: number,
  episodeNumber?: number,
): void {
  runInTransaction(({ writeStore }) => {
    const moviesResult = (readStore('indexer-movie-result', userId) || []) as IndexerMovieResult[];
    const seriesResult = (readStore('indexer-series-result', userId) ||
      []) as IndexerSeriesResult[];
    const blacklist = (readStore('indexer-blacklist', userId) || []) as string[];

    if (!type || type === 'movie') {
      const remainingMovies = moviesResult.filter((m) => Number(m.tmdbId) !== tmdbId);
      writeStore('indexer-movie-result', userId, remainingMovies);
    }

    if (!type || type === 'series') {
      const remainingSeries = seriesResult.filter((s) => {
        if (Number(s.tmdbId) !== tmdbId) return true;
        if (seasonNumber !== undefined && s.seasonNumber !== seasonNumber) return true;
        if (episodeNumber !== undefined && s.episodeNumber !== episodeNumber) return true;
        return false;
      });
      writeStore('indexer-series-result', userId, remainingSeries);
    }

    // Reset blacklist entries for this media so future searches can find them again
    const prefixMovie = `movie:${tmdbId}:`;
    const prefixSeries = `series:${tmdbId}:`;
    const filteredBlacklist = blacklist.filter((entry) => {
      if ((!type || type === 'movie') && entry.startsWith(prefixMovie)) return false;
      if ((!type || type === 'series') && entry.startsWith(prefixSeries)) return false;
      return true;
    });

    writeStore('indexer-blacklist', userId, filteredBlacklist);
  });
}

function getMovieTargetKey(movie: IndexerMovieResult): string {
  return `movie:${movie.tmdbId ?? movie.matchedWishlist?.tmdbId ?? movie.guid}`;
}

function getSeriesTargetKey(series: IndexerSeriesResult): string {
  const tmdbId = series.tmdbId ?? series.matchedWishlist?.tmdbId ?? series.guid;
  const season = series.seasonNumber ?? 'all';
  const episode = series.episodeNumber ?? 'all';
  return `series:${tmdbId}:${season}:${episode}`;
}

async function autoGrabMovies(
  userId: number,
  movies: IndexerMovieResult[],
): Promise<{
  downloadedGuids: Set<string>;
  downloadedTargetKeys: Set<string>;
  failedGuids: Set<string>;
}> {
  const downloadedGuids = new Set<string>();
  const downloadedTargetKeys = new Set<string>();
  const failedGuids = new Set<string>();

  const candidatesByTarget = new Map<string, IndexerMovieResult[]>();
  for (const movie of movies) {
    if (!movie.guid || !movie.matchedWishlist?.autoGrab) continue;
    const key = getMovieTargetKey(movie);
    const list = candidatesByTarget.get(key) ?? [];
    list.push(movie);
    candidatesByTarget.set(key, list);
  }

  if (candidatesByTarget.size === 0) {
    return { downloadedGuids, downloadedTargetKeys, failedGuids };
  }

  const indexerSettings = getIndexerSettings(userId);
  const { startDownload } = await import('./transmission');
  for (const [targetKey, candidates] of candidatesByTarget.entries()) {
    const sorted = sortByBestRelease(candidates, indexerSettings);
    for (const movie of sorted) {
      try {
        await startDownload(userId, movie.guid, 'movie', {
          tmdbId: movie.tmdbId ? Number(movie.tmdbId) : undefined,
        });
        downloadedGuids.add(movie.guid);
        downloadedTargetKeys.add(targetKey);
        break;
      } catch (dlErr) {
        failedGuids.add(movie.guid);
        console.log(`Auto-download failed for movie "${movie.title}": ${dlErr}`);
      }
    }
  }

  return { downloadedGuids, downloadedTargetKeys, failedGuids };
}

async function autoGrabSeries(
  userId: number,
  seriesList: IndexerSeriesResult[],
): Promise<{
  downloadedGuids: Set<string>;
  downloadedTargetKeys: Set<string>;
  failedGuids: Set<string>;
}> {
  const downloadedGuids = new Set<string>();
  const downloadedTargetKeys = new Set<string>();
  const failedGuids = new Set<string>();

  const candidatesByTarget = new Map<string, IndexerSeriesResult[]>();
  for (const series of seriesList) {
    if (!series.guid || !series.matchedWishlist?.autoGrab) continue;
    const key = getSeriesTargetKey(series);
    const list = candidatesByTarget.get(key) ?? [];
    list.push(series);
    candidatesByTarget.set(key, list);
  }

  if (candidatesByTarget.size === 0) {
    return { downloadedGuids, downloadedTargetKeys, failedGuids };
  }

  const indexerSettings = getIndexerSettings(userId);
  const { startDownload } = await import('./transmission');
  for (const [targetKey, candidates] of candidatesByTarget.entries()) {
    const sorted = sortByBestRelease(candidates, indexerSettings);
    for (const series of sorted) {
      try {
        await startDownload(userId, series.guid, 'series', {
          tmdbId: series.tmdbId ? Number(series.tmdbId) : undefined,
          seasonNumber: series.seasonNumber ?? undefined,
          episodeNumber: series.episodeNumber ?? undefined,
        });
        downloadedGuids.add(series.guid);
        downloadedTargetKeys.add(targetKey);
        break;
      } catch (dlErr) {
        failedGuids.add(series.guid);
        console.log(`Auto-download failed for series "${series.title}": ${dlErr}`);
      }
    }
  }

  return { downloadedGuids, downloadedTargetKeys, failedGuids };
}

async function triggerAutoGrabForMovie(
  userId: number,
  tmdbId: number,
  item: WishListItem,
  indexerSettings: IndexerSettings,
  blacklist: Set<string>,
  storeNonAutoGrabMatches: boolean,
): Promise<{ foundCount: number; downloadedCount: number }> {
  const cachedMovies = (
    (readStore('indexer-movie-result', userId) || []) as IndexerMovieResult[]
  ).filter((m) => Number(m.tmdbId) === tmdbId && !blacklist.has(`movie:${m.tmdbId}:${m.guid}`));
  const { movies: cachedMatches } = await extractWishlistItemsFromIndexerResults(
    [item],
    cachedMovies,
    [],
    indexerSettings,
  );

  let candidates = cachedMatches;
  let cameFromSearch = false;
  if (candidates.length === 0) {
    cameFromSearch = true;
    const searchResults = await searchMovieIndexer(userId, tmdbId);
    const nonBlacklisted = searchResults.filter(
      (m) => !blacklist.has(`movie:${m.tmdbId}:${m.guid}`),
    );
    const { movies: searchMatches } = await extractWishlistItemsFromIndexerResults(
      [item],
      nonBlacklisted,
      [],
      indexerSettings,
    );
    candidates = searchMatches;
  }

  if (candidates.length === 0) return { foundCount: 0, downloadedCount: 0 };

  const { downloadedGuids } = await autoGrabMovies(userId, candidates);
  if (downloadedGuids.size > 0) {
    const downloaded = candidates.find((c) => downloadedGuids.has(c.guid));
    addNotification(userId, {
      title: 'Téléchargement automatique lancé',
      message: downloaded?.title || item.title || `Film #${tmdbId}`,
      type: 'success',
      data: { tmdbId, type: 'movie' },
    });
  } else if (storeNonAutoGrabMatches && cameFromSearch) {
    runInTransaction(({ writeStore }) => {
      const existing = (readStore('indexer-movie-result', userId) || []) as IndexerMovieResult[];
      const existingKeys = new Set(existing.map((m) => `movie:${m.tmdbId}:${m.guid}`));
      const toAppend = candidates.filter((m) => !existingKeys.has(`movie:${m.tmdbId}:${m.guid}`));
      if (toAppend.length > 0) {
        writeStore('indexer-movie-result', userId, [...existing, ...toAppend]);
      }
    });
  }
  return { foundCount: candidates.length, downloadedCount: downloadedGuids.size };
}

function notifySeriesAutoGrab(
  userId: number,
  tmdbId: number,
  item: WishListItem,
  candidates: IndexerSeriesResult[],
  downloadedGuids: Set<string>,
) {
  if (downloadedGuids.size === 1) {
    const downloaded = candidates.find((c) => downloadedGuids.has(c.guid));
    addNotification(userId, {
      title: 'Téléchargement automatique lancé',
      message: downloaded?.title || item.title || `Série #${tmdbId}`,
      type: 'success',
      data: { tmdbId, type: 'series' },
    });
  } else if (downloadedGuids.size > 1) {
    const titles = candidates
      .filter((c) => downloadedGuids.has(c.guid))
      .map((c) => c.title || `Série #${tmdbId}`);
    addNotification(userId, {
      title: `${downloadedGuids.size} téléchargements automatiques d'épisodes lancés`,
      message:
        titles.slice(0, 3).join(', ') + (titles.length > 3 ? `… (+${titles.length - 3})` : ''),
      type: 'success',
      data: { count: downloadedGuids.size, type: 'series' },
    });
  }
}

async function triggerAutoGrabForSeries(
  userId: number,
  tmdbId: number,
  item: WishListItem,
  indexerSettings: IndexerSettings,
  blacklist: Set<string>,
  seasonNumber?: number,
  episodeNumber?: number,
  storeNonAutoGrabMatches = false,
): Promise<{ foundCount: number; downloadedCount: number }> {
  const cachedSeries = (
    (readStore('indexer-series-result', userId) || []) as IndexerSeriesResult[]
  ).filter((s) => Number(s.tmdbId) === tmdbId && !blacklist.has(`series:${s.tmdbId}:${s.guid}`));
  const { series: cachedMatches } = await extractWishlistItemsFromIndexerResults(
    [item],
    [],
    cachedSeries,
    indexerSettings,
  );

  const filterTargetScope = (list: IndexerSeriesResult[]) =>
    list.filter((s) => {
      if (
        seasonNumber !== undefined &&
        s.seasonNumber !== undefined &&
        s.seasonNumber !== seasonNumber
      ) {
        return false;
      }
      return episodeNumber === undefined || s.episodeNumber === episodeNumber;
    });

  let candidates = filterTargetScope(cachedMatches);
  let cameFromSearch = false;
  if (candidates.length === 0) {
    cameFromSearch = true;
    const searchResults = await searchSeriesIndexer(userId, tmdbId, 100, 0, seasonNumber);
    const nonBlacklisted = searchResults.filter(
      (s) => !blacklist.has(`series:${s.tmdbId}:${s.guid}`),
    );
    const { series: searchMatches } = await extractWishlistItemsFromIndexerResults(
      [item],
      [],
      nonBlacklisted,
      indexerSettings,
    );
    candidates = filterTargetScope(searchMatches);
  }

  if (candidates.length === 0) return { foundCount: 0, downloadedCount: 0 };

  const { downloadedGuids } = await autoGrabSeries(userId, candidates);
  if (downloadedGuids.size > 0) {
    notifySeriesAutoGrab(userId, tmdbId, item, candidates, downloadedGuids);
  } else if (storeNonAutoGrabMatches && cameFromSearch) {
    runInTransaction(({ writeStore }) => {
      const existing = (readStore('indexer-series-result', userId) || []) as IndexerSeriesResult[];
      const existingKeys = new Set(existing.map((s) => `series:${s.tmdbId}:${s.guid}`));
      const toAppend = candidates.filter((s) => !existingKeys.has(`series:${s.tmdbId}:${s.guid}`));
      if (toAppend.length > 0) {
        writeStore('indexer-series-result', userId, [...existing, ...toAppend]);
      }
    });
  }
  return { foundCount: candidates.length, downloadedCount: downloadedGuids.size };
}

export async function triggerAutoGrabForWishlistItem(
  userId: number,
  tmdbId: number,
  type: 'movie' | 'series',
  seasonNumber?: number,
  episodeNumber?: number,
  storeNonAutoGrabMatches = false,
): Promise<{ foundCount: number; downloadedCount: number }> {
  const safeTmdbId = Number(tmdbId) || 0;
  const safeType = type === 'series' ? 'series' : 'movie';
  try {
    const indexerSettings = getIndexerSettings(userId);
    if (!indexerSettings) {
      return { foundCount: 0, downloadedCount: 0 };
    }

    const wishlist = await getWishlist(userId);
    const item = wishlist.find((i) => i.tmdb === safeTmdbId && i.type === safeType);
    if (!item) {
      return { foundCount: 0, downloadedCount: 0 };
    }

    const blacklist = new Set<string>((readStore('indexer-blacklist', userId) || []) as string[]);

    if (safeType === 'movie') {
      return await triggerAutoGrabForMovie(
        userId,
        safeTmdbId,
        item,
        indexerSettings,
        blacklist,
        storeNonAutoGrabMatches,
      );
    }
    return await triggerAutoGrabForSeries(
      userId,
      safeTmdbId,
      item,
      indexerSettings,
      blacklist,
      seasonNumber,
      episodeNumber,
      storeNonAutoGrabMatches,
    );
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const sanitizedMessage = rawMessage.replaceAll(/[\r\n]/g, ' ');
    console.log(
      `Targeted auto-grab failed for ${safeType} #${safeTmdbId} (user ${Number(userId)}): ${sanitizedMessage}`,
    );
    return { foundCount: 0, downloadedCount: 0 };
  }
}

export async function scanAllWishlistForUser(
  userId: number,
): Promise<{ foundCount: number; downloadedCount: number }> {
  const wishlist = await getWishlist(userId);
  const results = await Promise.all(
    wishlist.map((item) =>
      triggerAutoGrabForWishlistItem(userId, item.tmdb, item.type, undefined, undefined, true),
    ),
  );
  return results.reduce(
    (acc, res) => ({
      foundCount: acc.foundCount + res.foundCount,
      downloadedCount: acc.downloadedCount + res.downloadedCount,
    }),
    { foundCount: 0, downloadedCount: 0 },
  );
}

async function resolveImdbToTmdb(
  imdbId: string,
  mediaType: 'movie' | 'series',
): Promise<{ tmdbId: number; tmdbMeta?: AvailabilityTmdbMetadata } | null> {
  const normalized = normalizeImdbId(imdbId);
  if (!normalized) return null;

  const cached = getMappedTmdbId(normalized, mediaType);
  if (cached) {
    return { tmdbId: cached };
  }

  try {
    const response = await proxyTmdb(`/find/${normalized}`, { external_source: 'imdb_id' });
    const list = mediaType === 'movie' ? response?.movie_results : response?.tv_results;
    const match = Array.isArray(list) ? list[0] : null;
    if (!match?.id) return null;

    const tmdbId = Number(match.id);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) return null;

    saveImdbTmdbMapping(normalized, mediaType, tmdbId);
    const rawDate = mediaType === 'movie' ? match.release_date : match.first_air_date;
    const releaseYear = rawDate ? Number(String(rawDate).slice(0, 4)) : null;

    return {
      tmdbId,
      tmdbMeta: {
        title: (mediaType === 'movie' ? match.title : match.name) || null,
        posterPath: match.poster_path || null,
        releaseYear: Number.isFinite(releaseYear) ? releaseYear : null,
        voteAverage: typeof match.vote_average === 'number' ? match.vote_average : null,
      },
    };
  } catch {
    return null;
  }
}

export type TmdbMetaLookupResult =
  { status: 'ok'; meta: AvailabilityTmdbMetadata } | { status: 'not_found' } | { status: 'error' };

export async function fetchTmdbMetadataForAvailability(
  mediaType: 'movie' | 'series',
  tmdbId: number,
): Promise<TmdbMetaLookupResult> {
  try {
    const tmdbType = mediaType === 'movie' ? TmdbType.movie : TmdbType.series;
    const req = buildDetailsRequest(tmdbType, tmdbId, {});
    const details = await proxyTmdb(req.path, req.query);
    if (!details?.id) return { status: 'error' };

    const rawDate = mediaType === 'movie' ? details.release_date : details.first_air_date;
    const releaseYear = rawDate ? Number(String(rawDate).slice(0, 4)) : null;
    const genres = Array.isArray(details.genres)
      ? details.genres
          .map((g: { name?: string }) => g?.name)
          .filter((n: unknown): n is string => Boolean(n))
      : undefined;

    return {
      status: 'ok',
      meta: {
        title:
          (mediaType === 'movie'
            ? details.title || details.original_title
            : details.name || details.original_name) || null,
        posterPath: details.poster_path || null,
        releaseYear: Number.isFinite(releaseYear) ? releaseYear : null,
        voteAverage: typeof details.vote_average === 'number' ? details.vote_average : null,
        genres,
      },
    };
  } catch (error) {
    if (error instanceof ErrorCode && error.message === messages.tmdb.invalidResponse) {
      return { status: 'not_found' };
    }
    return { status: 'error' };
  }
}

export async function syncRssItemsToAvailabilityCache<
  T extends IndexerMovieResult | IndexerSeriesResult,
>(
  indexerUrl: string | null | undefined,
  mediaType: 'movie' | 'series',
  items: T[],
): Promise<number> {
  if (!Array.isArray(items) || items.length === 0) return 0;

  const grouped = new Map<number, { items: T[]; tmdbMeta?: AvailabilityTmdbMetadata }>();

  for (const item of items) {
    let resolvedId =
      item.tmdbId && Number.isFinite(Number(item.tmdbId)) && Number(item.tmdbId) > 0
        ? Number(item.tmdbId)
        : null;
    let tmdbMeta: AvailabilityTmdbMetadata | undefined;

    if (resolvedId && item.imdbId) {
      saveImdbTmdbMapping(item.imdbId, mediaType, resolvedId);
    } else if (!resolvedId && item.imdbId) {
      const resolved = await resolveImdbToTmdb(item.imdbId, mediaType);
      if (resolved) {
        resolvedId = resolved.tmdbId;
        tmdbMeta = resolved.tmdbMeta;
      }
    }

    if (!resolvedId && item.title) {
      resolvedId = findTmdbIdByTitleAndYear(mediaType, item.title);
    }

    if (!resolvedId) continue;

    // Enrich item in-place so downstream wishlist matching also benefits from resolved tmdbId
    item.tmdbId = String(resolvedId);

    const bucket = grouped.get(resolvedId);
    if (bucket) {
      bucket.items.push(item);
      if (!bucket.tmdbMeta && tmdbMeta) bucket.tmdbMeta = tmdbMeta;
    } else {
      grouped.set(resolvedId, { items: [item], tmdbMeta });
    }
  }

  let persistedCount = 0;
  for (const [tmdbId, group] of grouped.entries()) {
    let tmdbMeta = group.tmdbMeta;
    if (!tmdbMeta && !hasAvailabilityMetadata(indexerUrl, mediaType, tmdbId)) {
      const lookup = await fetchTmdbMetadataForAvailability(mediaType, tmdbId);
      if (lookup.status === 'not_found') {
        // Skip invalid/non-existent TMDB IDs (e.g. TVDB IDs mislabeled as tmdbid by indexers)
        continue;
      }
      if (lookup.status === 'ok') {
        tmdbMeta = lookup.meta;
      }
    }
    mergeRssAvailabilityResults({
      indexerUrl,
      mediaType,
      tmdbId,
      results: group.items,
      tmdbMeta,
    });
    persistedCount += 1;
  }

  return persistedCount;
}

export async function prefetchDeepRssPage(
  userId: number,
  mediaType: 'movie' | 'series',
  page: number,
  limit = 100,
  query?: string,
): Promise<{ fetched: number; persisted: number }> {
  const settings = getIndexerSettings(userId);
  if (!settings?.url) {
    return { fetched: 0, persisted: 0 };
  }

  const offset = Math.max(1, page) * limit;
  const items =
    mediaType === 'movie'
      ? await getLastMovies(userId, limit, offset, query)
      : await getLastSeries(userId, limit, offset, query);

  const persisted = await syncRssItemsToAvailabilityCache(settings.url, mediaType, items);
  return { fetched: items.length, persisted };
}

// Automated job to search wishlist items in the indexer and update their status
export async function processWishlistIndexer() {
  lastRunAt = new Date().toISOString();
  if (intervalId && activeIntervalMinutes) {
    nextRunAt = new Date(Date.now() + activeIntervalMinutes * 60 * 1000).toISOString();
  }
  const users = getUsers();
  const rssByScope = new Map<
    string,
    { lastMovies: IndexerMovieResult[]; lastSeries: IndexerSeriesResult[] }
  >();
  let totalAvailabilityUpdates = 0;

  for (const user of users) {
    try {
      const indexerSettings = getIndexerSettings(user.id);
      if (!indexerSettings?.url) {
        continue;
      }

      const scope = computeIndexerScope(indexerSettings.url);
      let cachedRss = rssByScope.get(scope);
      if (!cachedRss) {
        const lastMovies = await getLastMovies(user.id);
        const lastSeries = await getLastSeries(user.id);
        const updatedMovies = await syncRssItemsToAvailabilityCache(
          indexerSettings.url,
          'movie',
          lastMovies,
        );
        const updatedSeries = await syncRssItemsToAvailabilityCache(
          indexerSettings.url,
          'series',
          lastSeries,
        );
        totalAvailabilityUpdates += updatedMovies + updatedSeries;
        cachedRss = { lastMovies, lastSeries };
        rssByScope.set(scope, cachedRss);
      }

      const wishlist = await getWishlist(user.id);
      if (wishlist.length === 0) {
        continue;
      }
      console.log(`Processing wishlist indexer for user ${user.username}`);
      const { lastMovies, lastSeries } = cachedRss;
      const { movies: moviesFounds, series: seriesFounds } =
        await extractWishlistItemsFromIndexerResults(
          wishlist,
          lastMovies,
          lastSeries,
          indexerSettings,
        );

      if (moviesFounds.length > 0 || seriesFounds.length > 0) {
        console.log(
          `User ${user.username} has ${moviesFounds.length} movies and ${seriesFounds.length} series found in indexer`,
        );

        const blacklist = (readStore('indexer-blacklist', user.id) || []) as string[];
        const initialMoviesResult = (readStore('indexer-movie-result', user.id) ||
          []) as IndexerMovieResult[];
        const initialSeriesResult = (readStore('indexer-series-result', user.id) ||
          []) as IndexerSeriesResult[];

        const moviesKey = new Set(initialMoviesResult.map((m) => `movie:${m.tmdbId}:${m.guid}`));
        const seriesKey = new Set(initialSeriesResult.map((s) => `series:${s.tmdbId}:${s.guid}`));

        const remainingMovies = moviesFounds.filter(
          (m) =>
            !blacklist.includes(`movie:${m.tmdbId}:${m.guid}`) &&
            !moviesKey.has(`movie:${m.tmdbId}:${m.guid}`),
        );
        const remainingSeries = seriesFounds.filter(
          (s) =>
            !blacklist.includes(`series:${s.tmdbId}:${s.guid}`) &&
            !seriesKey.has(`series:${s.tmdbId}:${s.guid}`),
        );

        // Auto-Download (Auto-Grab) pour les favoris ayant l'option activée
        const [
          {
            downloadedGuids: autoDownloadedMovieGuids,
            downloadedTargetKeys: autoDownloadedMovieTargets,
            failedGuids: failedMovieGuids,
          },
          {
            downloadedGuids: autoDownloadedSeriesGuids,
            downloadedTargetKeys: autoDownloadedSeriesTargets,
            failedGuids: failedSeriesGuids,
          },
        ] = await Promise.all([
          autoGrabMovies(user.id, remainingMovies),
          autoGrabSeries(user.id, remainingSeries),
        ]);

        // Ne persister dans indexer-*-result que les résultats non consommés et non en échec d'auto-download
        const moviesToStore = remainingMovies.filter(
          (m) =>
            !autoDownloadedMovieTargets.has(getMovieTargetKey(m)) && !failedMovieGuids.has(m.guid),
        );
        const seriesToStore = remainingSeries.filter(
          (s) =>
            !autoDownloadedSeriesTargets.has(getSeriesTargetKey(s)) &&
            !failedSeriesGuids.has(s.guid),
        );

        if (moviesToStore.length > 0 || seriesToStore.length > 0) {
          runInTransaction(({ writeStore }) => {
            if (moviesToStore.length > 0) {
              const latestMovies = (readStore('indexer-movie-result', user.id) ||
                []) as IndexerMovieResult[];
              const latestKeys = new Set(latestMovies.map((m) => `movie:${m.tmdbId}:${m.guid}`));
              const toAppend = moviesToStore.filter(
                (m) => !latestKeys.has(`movie:${m.tmdbId}:${m.guid}`),
              );
              if (toAppend.length > 0) {
                writeStore('indexer-movie-result', user.id, [...latestMovies, ...toAppend]);
              }
            }
            if (seriesToStore.length > 0) {
              const latestSeries = (readStore('indexer-series-result', user.id) ||
                []) as IndexerSeriesResult[];
              const latestKeys = new Set(latestSeries.map((s) => `series:${s.tmdbId}:${s.guid}`));
              const toAppend = seriesToStore.filter(
                (s) => !latestKeys.has(`series:${s.tmdbId}:${s.guid}`),
              );
              if (toAppend.length > 0) {
                writeStore('indexer-series-result', user.id, [...latestSeries, ...toAppend]);
              }
            }
          });
        }

        // Notifications pour les nouveaux résultats
        const notifiableMovies = remainingMovies.filter((m) => !failedMovieGuids.has(m.guid));
        const notifiableSeries = remainingSeries.filter((s) => !failedSeriesGuids.has(s.guid));

        const uniqueMovieTitles = [
          ...new Set(notifiableMovies.map((m) => m.title || `Film #${m.tmdbId}`)),
        ];
        const uniqueSeriesTitles = [
          ...new Set(notifiableSeries.map((s) => s.title || `Série #${s.tmdbId}`)),
        ];

        if (uniqueMovieTitles.length === 1) {
          const isAutoDl = autoDownloadedMovieGuids.has(notifiableMovies[0].guid || '');
          addNotification(user.id, {
            title: isAutoDl ? 'Téléchargement automatique lancé' : 'Film disponible',
            message: uniqueMovieTitles[0],
            type: isAutoDl ? 'success' : 'search',
            data: { tmdbId: notifiableMovies[0].tmdbId, type: 'movie' },
          });
        } else if (uniqueMovieTitles.length > 1) {
          const autoDlCount = autoDownloadedMovieGuids.size;
          addNotification(user.id, {
            title:
              autoDlCount > 0
                ? `${autoDlCount} téléchargements automatiques de films lancés`
                : `${uniqueMovieTitles.length} nouveaux films disponibles`,
            message:
              uniqueMovieTitles.slice(0, 3).join(', ') +
              (uniqueMovieTitles.length > 3 ? `… (+${uniqueMovieTitles.length - 3})` : ''),
            type: autoDlCount > 0 ? 'success' : 'search',
            data: { count: uniqueMovieTitles.length, type: 'movie' },
          });
        }

        if (uniqueSeriesTitles.length === 1) {
          const isAutoDl = autoDownloadedSeriesGuids.has(notifiableSeries[0].guid || '');
          addNotification(user.id, {
            title: isAutoDl ? 'Téléchargement automatique lancé' : 'Épisode disponible',
            message: uniqueSeriesTitles[0],
            type: isAutoDl ? 'success' : 'search',
            data: { tmdbId: notifiableSeries[0].tmdbId, type: 'series' },
          });
        } else if (uniqueSeriesTitles.length > 1) {
          const autoDlCount = autoDownloadedSeriesGuids.size;
          addNotification(user.id, {
            title:
              autoDlCount > 0
                ? `${autoDlCount} téléchargements automatiques d'épisodes lancés`
                : `${uniqueSeriesTitles.length} nouveaux épisodes disponibles`,
            message:
              uniqueSeriesTitles.slice(0, 3).join(', ') +
              (uniqueSeriesTitles.length > 3 ? `… (+${uniqueSeriesTitles.length - 3})` : ''),
            type: autoDlCount > 0 ? 'success' : 'search',
            data: { count: uniqueSeriesTitles.length, type: 'series' },
          });
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`Error processing wishlist indexer for user ${user.username}: ${message}`);
    }
  }

  if (totalAvailabilityUpdates > 0) {
    emitToAllUsers('availability', {
      count: totalAvailabilityUpdates,
      updatedAt: new Date().toISOString(),
    });
  }
}

// Process wishlist periodically to check for new releases in the indexer
let intervalId: NodeJS.Timeout | null = null;
let activeIntervalMinutes: number | null = null;
let lastRunAt: string | null = null;
let nextRunAt: string | null = null;

export function getIndexerProcessStatus(): {
  active: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
} {
  const config = readGlobalConfig();
  return {
    active: Boolean(intervalId),
    intervalMinutes: config.pullAutoIntervalMinutes,
    lastRunAt,
    nextRunAt,
  };
}

export function updateIndexerProcess() {
  const config = readGlobalConfig();
  const desiredInterval = config.pullAutoIntervalMinutes;
  if (config.pullAuto) {
    if (!intervalId || activeIntervalMinutes !== desiredInterval) {
      if (intervalId) {
        clearInterval(intervalId);
      }
      console.info(`Starting wishlist indexer process (every ${desiredInterval} min)...`);
      activeIntervalMinutes = desiredInterval;
      intervalId = setInterval(processWishlistIndexer, desiredInterval * 60 * 1000);
      nextRunAt = new Date(Date.now() + desiredInterval * 60 * 1000).toISOString();
    }
  } else if (intervalId) {
    console.info('Stopping wishlist indexer process...');
    clearInterval(intervalId);
    intervalId = null;
    activeIntervalMinutes = null;
    nextRunAt = null;
  }
}

// Call updateIndexerProcess on server start to initialize the process based on the current configuration
setTimeout(() => {
  updateIndexerProcess();
}, 1000);

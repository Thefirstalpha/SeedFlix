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

const QUALITY_PATTERNS: Array<{ regex: RegExp; value: string }> = [
  { regex: /(?:^|[\s._\-[\]()])(?:2160p|2160|4k|uhd)(?:$|[\s._\-[\]()])/i, value: '2160p' },
  { regex: /(?:^|[\s._\-[\]()])(?:1080p|1080i|1080)(?:$|[\s._\-[\]()])/i, value: '1080p' },
  { regex: /(?:^|[\s._\-[\]()])(?:720p|720)(?:$|[\s._\-[\]()])/i, value: '720p' },
  { regex: /(?:^|[\s._\-[\]()])(?:480p|480|576p|576|sd)(?:$|[\s._\-[\]()])/i, value: '480p' },
];

const SOURCE_PATTERNS: Array<{ regex: RegExp; value: string }> = [
  { regex: /(?:^|[\s._\-[\]()])(?:web-?dl|web)(?:$|[\s._\-[\]()])/i, value: 'WEB' },
  { regex: /(?:^|[\s._\-[\]()])(?:webrip)(?:$|[\s._\-[\]()])/i, value: 'WEBRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:hdrip)(?:$|[\s._\-[\]()])/i, value: 'HDRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:bdrip|brrip)(?:$|[\s._\-[\]()])/i, value: 'BDRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:dvdrip|dvd)(?:$|[\s._\-[\]()])/i, value: 'DVDRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:hdtv)(?:$|[\s._\-[\]()])/i, value: 'HDTV' },
  { regex: /(?:^|[\s._\-[\]()])(?:sdtv)(?:$|[\s._\-[\]()])/i, value: 'SDTV' },
  { regex: /(?:^|[\s._\-[\]()])(?:bluray|remux)(?:$|[\s._\-[\]()])/i, value: 'BluRay' },
];

const LANGUAGE_PATTERNS: Array<{ regex: RegExp; value: string }> = [
  { regex: /(?:^|[\s._\-[\]()])(?:vostfr|subfrench)(?:$|[\s._\-[\]()])/i, value: 'VOSTFR' },
  { regex: /(?:^|[\s._\-[\]()])(?:truefrench|vff)(?:$|[\s._\-[\]()])/i, value: 'VFF' },
  { regex: /(?:^|[\s._\-[\]()])(?:vf2)(?:$|[\s._\-[\]()])/i, value: 'VF2' },
  { regex: /(?:^|[\s._\-[\]()])(?:vfq)(?:$|[\s._\-[\]()])/i, value: 'VFQ' },
  { regex: /(?:^|[\s._\-[\]()])(?:multi)(?:$|[\s._\-[\]()])/i, value: 'MULTI' },
  { regex: /(?:^|[\s._\-[\]()])(?:french|vf)(?:$|[\s._\-[\]()])/i, value: 'VF' },
  { regex: /(?:^|[\s._\-[\]()])(?:vo|eng|english)(?:$|[\s._\-[\]()])/i, value: 'VO' },
];

export function normalizeQuality(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const val = String(raw).trim().toLowerCase();
  if (['2160', '2160p', '4k', 'uhd'].includes(val)) return '2160p';
  if (['1080', '1080p', '1080i'].includes(val)) return '1080p';
  if (['720', '720p'].includes(val)) return '720p';
  if (['480', '480p', '576', '576p', 'sd'].includes(val)) return '480p';
  return extractQuality(val) || val;
}

export function normalizeLanguage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const val = String(raw).trim();
  const upper = val.toUpperCase();
  if (['VOSTFR', 'SUBFRENCH'].includes(upper)) return 'VOSTFR';
  if (['VFF', 'TRUEFRENCH'].includes(upper)) return 'VFF';
  if (['VF2'].includes(upper)) return 'VF2';
  if (['VFQ'].includes(upper)) return 'VFQ';
  if (['MULTI'].includes(upper)) return 'MULTI';
  if (['VF', 'FRENCH', 'FR'].includes(upper)) return 'VF';
  if (['VO', 'ENG', 'ENGLISH', 'EN'].includes(upper)) return 'VO';
  return extractLanguage(val) || upper;
}

export function extractQuality(title: string): string | null {
  const normalized = String(title || '');
  for (const { regex, value } of QUALITY_PATTERNS) {
    if (regex.test(normalized)) {
      return value;
    }
  }
  return null;
}

export function extractSource(title: string): string | null {
  const normalized = String(title || '');
  for (const { regex, value } of SOURCE_PATTERNS) {
    if (regex.test(normalized)) {
      return value;
    }
  }
  return null;
}

export function extractLanguage(title: string): string | null {
  const normalized = String(title || '');
  for (const { regex, value } of LANGUAGE_PATTERNS) {
    if (regex.test(normalized)) {
      return value;
    }
  }
  return null;
}

export function extractSeasonNumber(title: string): number | null {
  const normalized = String(title || '').toLowerCase();

  // 1. Check explicit "saison X" or "season X"
  const textSeasonMatch = new RegExp(/(?:saison|season)[\s._-]?(\d{1,3})(?=[^a-z0-9]|$)/).exec(
    normalized,
  );
  if (textSeasonMatch?.[1]) {
    return Number(textSeasonMatch[1]);
  }

  // 2. Check "S01", "S01E05", "S1"
  const seasonMatch = new RegExp(
    /(?:^|[^a-z0-9])s(\d{1,3})(?=e\d{1,4}|[\s._-]e\d{1,4}|[^a-z0-9]|$)/,
  ).exec(normalized);
  if (seasonMatch?.[1]) {
    return Number(seasonMatch[1]);
  }

  // 3. Check "1x05" (e.g. season 1, episode 5)
  const crossMatch = new RegExp(/(?:^|[^a-z0-9])(\d{1,2})x\d{1,4}(?=[^a-z0-9]|$)/).exec(normalized);
  if (crossMatch?.[1]) {
    return Number(crossMatch[1]);
  }

  return null;
}

export function extractEpisodeNumber(title: string): number | null {
  const normalized = String(title || '').toLowerCase();

  // 1. Check "S01E05" or "S01.E05"
  const compactMatch = new RegExp(/(?:^|[^a-z0-9])s\d{1,3}[\s._-]?e(\d{1,4})(?=[^a-z0-9]|$)/).exec(
    normalized,
  );
  if (compactMatch?.[1]) {
    return Number(compactMatch[1]);
  }

  // 2. Check "1x05"
  const crossMatch = new RegExp(/(?:^|[^a-z0-9])\d{1,2}x(\d{1,4})(?=[^a-z0-9]|$)/).exec(normalized);
  if (crossMatch?.[1]) {
    return Number(crossMatch[1]);
  }

  // 3. Check "Episode 5", "Épisode 5", "Ep.5", "Ep 05"
  const textEpisodeMatch = new RegExp(
    /(?:^|[^a-z0-9])(?:episode|épisode|ep)[\s._-]?(\d{1,4})(?=[^a-z0-9]|$)/,
  ).exec(normalized);
  if (textEpisodeMatch?.[1]) {
    return Number(textEpisodeMatch[1]);
  }

  // 4. Check single "E05"
  const episodeMatch = new RegExp(/(?:^|[^a-z0-9])e(\d{1,4})(?=[^a-z0-9]|$)/).exec(normalized);
  if (episodeMatch?.[1]) {
    return Number(episodeMatch[1]);
  }

  return null;
}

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

function normalizeTorznabAttrs(block: any): Array<{ name: string; value: any }> {
  const attr = block?.['torznab:attr'];
  if (Array.isArray(attr)) {
    return attr;
  }
  if (attr) {
    return [attr];
  }
  return [];
}

async function parseMovieIndexerResponse(xmlBody: any): Promise<IndexerMovieResult[]> {
  if (!xmlBody?.rss?.channel) {
    throw new ErrorCode('Invalid Indexer response format');
  }

  const rawItemBlocks = xmlBody.rss?.channel?.item || [];
  const itemBlocks = Array.isArray(rawItemBlocks) ? rawItemBlocks : [rawItemBlocks];

  let results: IndexerMovieResult[] = [];

  for (const block of itemBlocks) {
    if (!block) continue;
    const title = block?.title;
    const link = block?.link;
    const guidMatch =
      typeof block?.guid === 'object' && block?.guid !== null
        ? block.guid['#text'] || String(block.guid)
        : block?.guid;
    const pubDateMatch = block?.pubDate;
    const rawAttrs = normalizeTorznabAttrs(block);
    const attributes = rawAttrs.reduce(
      (acc: Record<string, any>, item: { name: string; value: any }) => {
        if (item?.name) acc[item.name] = item.value;
        return acc;
      },
      {},
    );

    results.push({
      title: String(title ?? ''),
      link: typeof link === 'string' ? link : '',
      guid: String(guidMatch),
      pubDate: typeof pubDateMatch === 'string' ? pubDateMatch : undefined,
      tmdbId: attributes.tmdbid || undefined,
      imdbId: normalizeImdbId(attributes.imdbid || attributes.imdb) || undefined,
      size: attributes.size ? Number(attributes.size) : undefined,
      sizeHuman: attributes.size ? humanFileSize(Number(attributes.size)) : undefined,
      seeders: attributes.seeders ? Number(attributes.seeders) : undefined,
      leechers: attributes.leechers ? Number(attributes.leechers) : undefined,
      quality: extractQuality(title) || normalizeQuality(attributes.quality) || undefined,
      language: extractLanguage(title) || normalizeLanguage(attributes.language) || undefined,
      categories: attributes.categories
        ? String(attributes.categories)
            .split(',')
            .map((s) => s.trim())
        : undefined,
    });
  }

  return results;
}

async function parseSeriesIndexerResponse(xmlBody: any): Promise<IndexerSeriesResult[]> {
  if (!xmlBody?.rss?.channel) {
    throw new ErrorCode('Invalid Indexer response format');
  }

  const rawItemBlocks = xmlBody.rss?.channel?.item || [];
  const itemBlocks = Array.isArray(rawItemBlocks) ? rawItemBlocks : [rawItemBlocks];

  let results: IndexerSeriesResult[] = [];

  for (const block of itemBlocks) {
    if (!block) continue;
    const title = block?.title;
    const link = block?.link;
    const guidMatch =
      typeof block?.guid === 'object' && block?.guid !== null
        ? block.guid['#text'] || String(block.guid)
        : block?.guid;
    const pubDateMatch = block?.pubDate;
    const rawAttrs = normalizeTorznabAttrs(block);
    const attributes = rawAttrs.reduce(
      (acc: Record<string, any>, item: { name: string; value: any }) => {
        if (item?.name) acc[item.name] = item.value;
        return acc;
      },
      {},
    );

    results.push({
      title: typeof title === 'string' ? title : '',
      link: typeof link === 'string' ? link : '',
      guid: String(guidMatch),
      pubDate: typeof pubDateMatch === 'string' ? pubDateMatch : undefined,
      tmdbId: attributes.tmdbid || undefined,
      imdbId: normalizeImdbId(attributes.imdbid || attributes.imdb) || undefined,
      size: attributes.size ? Number(attributes.size) : undefined,
      sizeHuman: attributes.size ? humanFileSize(Number(attributes.size)) : undefined,
      seeders: attributes.seeders ? Number(attributes.seeders) : undefined,
      leechers: attributes.leechers ? Number(attributes.leechers) : undefined,
      quality: extractQuality(title) || normalizeQuality(attributes.quality) || undefined,
      language: extractLanguage(title) || normalizeLanguage(attributes.language) || undefined,
      categories: attributes.categories
        ? String(attributes.categories)
            .split(',')
            .map((s) => s.trim())
        : undefined,
      seasonNumber: attributes.season
        ? Number(attributes.season)
        : extractSeasonNumber(title) || undefined,
      episodeNumber: attributes.episode
        ? Number(attributes.episode)
        : extractEpisodeNumber(title) || undefined,
    });
  }

  return results;
}

function humanFileSize(size: number): string {
  const i = size === 0 ? 0 : Math.floor(Math.log(size) / Math.log(1024));
  const humanSize = Number((size / Math.pow(1024, i)).toFixed(2));
  const unit = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'][i];
  return `${humanSize} ${unit}`;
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
  const name = movie.original_title || movie.title;
  const response = await searchTorznab(settings, name, movieId, limit, offset);
  const results = await parseMovieIndexerResponse(response);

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
  let name = series.original_name || series.name;
  if (season !== undefined) name = name.concat(` ${String(season).padStart(2, '0')}`);
  const response = await searchTorznab(settings, name, seriesId, limit, offset);
  const results = await parseSeriesIndexerResponse(response);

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

function matchesQualityFilter(
  result: IndexerMovieResult | IndexerSeriesResult,
  qualities?: string[],
): boolean {
  if (!Array.isArray(qualities) || qualities.length === 0 || qualities.includes('all')) {
    return true;
  }
  const normalizedQuality = normalizeQuality(extractQuality(result.title) || result.quality);
  if (!normalizedQuality) return false;
  const targetQualities = qualities.map(normalizeQuality).filter(Boolean);
  return targetQualities.includes(normalizedQuality);
}

function matchesLanguageFilter(
  result: IndexerMovieResult | IndexerSeriesResult,
  languages?: string[],
): boolean {
  if (!Array.isArray(languages) || languages.length === 0 || languages.includes('all')) {
    return true;
  }
  const normalizedLanguage = normalizeLanguage(extractLanguage(result.title) || result.language);
  if (!normalizedLanguage) return false;
  const targetLanguages = languages.map(normalizeLanguage).filter(Boolean);
  return targetLanguages.includes(normalizedLanguage);
}

function matchesSeedersAndSizeFilter(
  result: IndexerMovieResult | IndexerSeriesResult,
  settings: IndexerSettings,
): boolean {
  if (
    settings.minSeeders &&
    settings.minSeeders > 0 &&
    (result.seeders ?? 0) < settings.minSeeders
  ) {
    return false;
  }
  if (result.size === undefined || result.size === null) {
    return true;
  }
  if (
    settings.minSizeMb &&
    settings.minSizeMb > 0 &&
    result.size < settings.minSizeMb * 1024 * 1024
  ) {
    return false;
  }
  if (
    settings.maxSizeMb &&
    settings.maxSizeMb > 0 &&
    result.size > settings.maxSizeMb * 1024 * 1024
  ) {
    return false;
  }
  return true;
}

function matchesExcludedKeywords(
  result: IndexerMovieResult | IndexerSeriesResult,
  excludedKeywords?: string[],
): boolean {
  if (!Array.isArray(excludedKeywords) || excludedKeywords.length === 0) {
    return true;
  }
  const lowerTitle = String(result.title || '').toLowerCase();
  return !excludedKeywords.some((kw) => {
    const normalizedKw = kw.trim().toLowerCase();
    return Boolean(normalizedKw && lowerTitle.includes(normalizedKw));
  });
}

export function matchesIndexerFilters(
  result: IndexerMovieResult | IndexerSeriesResult,
  settings?: IndexerSettings | null,
): boolean {
  if (!settings) return true;
  return (
    matchesQualityFilter(result, settings.qualities) &&
    matchesLanguageFilter(result, settings.languages) &&
    matchesSeedersAndSizeFilter(result, settings) &&
    matchesExcludedKeywords(result, settings.excludedKeywords)
  );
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

function getQualityPriorityIndex(
  item: { title?: string; quality?: string | null },
  settings?: IndexerSettings | null,
): number {
  const qualities = settings?.qualities;
  if (!Array.isArray(qualities) || qualities.length === 0 || qualities.includes('all')) {
    return 0;
  }
  const normalizedTarget = qualities.map(normalizeQuality).filter(Boolean) as string[];
  const rawQuality = extractQuality(item.title || '') || item.quality;
  const normalizedItem = normalizeQuality(rawQuality);
  if (!normalizedItem) return normalizedTarget.length;
  const idx = normalizedTarget.indexOf(normalizedItem);
  return idx === -1 ? normalizedTarget.length : idx;
}

function sortByBestRelease<
  T extends { title?: string; quality?: string | null; seeders?: number | null },
>(items: T[], settings?: IndexerSettings | null): T[] {
  return [...items].sort((a, b) => {
    const priorityDiff =
      getQualityPriorityIndex(a, settings) - getQualityPriorityIndex(b, settings);
    if (priorityDiff !== 0) return priorityDiff;
    return (b.seeders ?? 0) - (a.seeders ?? 0);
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

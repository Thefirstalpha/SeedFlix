import { createHash } from 'node:crypto';
import {
  AvailabilityBatchItemQuery,
  AvailabilityCacheStats,
  AvailabilityCatalogItem,
  AvailabilityCatalogResponse,
  AvailabilitySource,
  AvailabilityStatus,
  IndexerAvailabilitySummary,
  IndexerMovieResult,
  IndexerSeriesResult,
} from '../../common/indexer';
import type { WishListItem } from '../../common/wishlist';
import { IndexerSettings } from '../../common/settings';
import { db } from './db';

const RECENT_RELEASE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const OLDER_RELEASE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_STORED_RELEASES_META = 100;

export interface CompactReleaseMeta {
  title: string;
  link: string;
  guid: string;
  quality?: string | null;
  language?: string | null;
  seeders?: number | null;
  size?: number | null;
}

export interface AvailabilityTmdbMetadata {
  title?: string | null;
  posterPath?: string | null;
  releaseYear?: number | null;
  voteAverage?: number | null;
  genres?: string[] | null;
}

export interface RecordAvailabilityParams {
  indexerUrl?: string | null;
  mediaType: 'movie' | 'series';
  tmdbId: number;
  results: Array<IndexerMovieResult | IndexerSeriesResult>;
  source: AvailabilitySource;
  tmdbMeta?: AvailabilityTmdbMetadata;
}

export type ReleaseFilterPredicate = (
  release: IndexerMovieResult | IndexerSeriesResult,
  settings?: IndexerSettings | null,
) => boolean;

interface AvailabilityRow {
  indexer_scope: string;
  media_type: 'movie' | 'series';
  tmdb_id: number;
  status: AvailabilityStatus;
  result_count: number;
  max_seeders: number | null;
  qualities_json: string;
  languages_json: string;
  seasons_json: string | null;
  releases_meta_json: string;
  source: AvailabilitySource;
  title: string | null;
  poster_path: string | null;
  release_year: number | null;
  vote_average: number | null;
  genres_json: string | null;
  last_checked_at: string;
  expires_at: string | null;
}

/**
 * Computes a deterministic scope key for an indexer URL so availability
 * entries are isolated per indexer instance.
 */
export function computeIndexerScope(url?: string | null): string {
  const normalized = String(url || '')
    .trim()
    .toLowerCase()
    .replace(/\/+$/, '');
  if (!normalized) {
    return 'default';
  }
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

/**
 * Computes an adaptive expiration timestamp for negative ("unavailable") cache
 * entries: 24h for recent releases (current or previous year), 7 days for older ones.
 */
export function computeNegativeExpiresAt(
  releaseYear?: number | null,
  now: Date = new Date(),
): string {
  const currentYear = now.getUTCFullYear();
  const isRecent =
    typeof releaseYear === 'number' &&
    Number.isFinite(releaseYear) &&
    releaseYear >= currentYear - 1;
  const ttlMs = isRecent ? RECENT_RELEASE_TTL_MS : OLDER_RELEASE_TTL_MS;
  return new Date(now.getTime() + ttlMs).toISOString();
}

function safeParseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function toCompactReleasesMeta(
  results: Array<IndexerMovieResult | IndexerSeriesResult>,
): CompactReleaseMeta[] {
  return results.slice(0, MAX_STORED_RELEASES_META).map((item) => ({
    title: String(item.title || ''),
    link: String(item.link || ''),
    guid: String(item.guid || ''),
    quality: item.quality ?? null,
    language: item.language ?? null,
    seeders: item.seeders ?? null,
    size: item.size ?? null,
  }));
}

function extractUniqueStrings(values: Array<string | null | undefined>): string[] {
  const unique = new Set<string>();
  for (const val of values) {
    const trimmed = typeof val === 'string' ? val.trim() : '';
    if (trimmed) unique.add(trimmed);
  }
  return Array.from(unique);
}

function extractUniqueSeasons(
  results: Array<IndexerMovieResult | IndexerSeriesResult>,
): number[] | null {
  const seasons = new Set<number>();
  for (const item of results) {
    if ('seasonNumber' in item && typeof item.seasonNumber === 'number' && item.seasonNumber > 0) {
      seasons.add(item.seasonNumber);
    }
  }
  if (seasons.size === 0) return null;
  return Array.from(seasons).sort((a, b) => a - b);
}

function computeMaxSeeders(
  results: Array<IndexerMovieResult | IndexerSeriesResult>,
): number | null {
  let max: number | null = null;
  for (const item of results) {
    if (typeof item.seeders === 'number' && Number.isFinite(item.seeders)) {
      if (max === null || item.seeders > max) {
        max = item.seeders;
      }
    }
  }
  return max;
}

/**
 * Records or updates the availability summary for a movie or series in SQLite.
 */
export function recordAvailabilityFromResults({
  indexerUrl,
  mediaType,
  tmdbId,
  results,
  source,
  tmdbMeta,
}: RecordAvailabilityParams): IndexerAvailabilitySummary {
  const scope = computeIndexerScope(indexerUrl);
  const now = new Date();
  const lastCheckedAt = now.toISOString();
  const status: AvailabilityStatus = results.length > 0 ? 'available' : 'unavailable';
  const qualities = extractUniqueStrings(results.map((r) => r.quality));
  const languages = extractUniqueStrings(results.map((r) => r.language));
  const seasons = mediaType === 'series' ? extractUniqueSeasons(results) : null;
  const maxSeeders = computeMaxSeeders(results);
  const releasesMeta = toCompactReleasesMeta(results);
  const expiresAt =
    status === 'unavailable' ? computeNegativeExpiresAt(tmdbMeta?.releaseYear, now) : null;

  db.prepare(
    `
    INSERT INTO indexer_availability (
      indexer_scope,
      media_type,
      tmdb_id,
      status,
      result_count,
      max_seeders,
      qualities_json,
      languages_json,
      seasons_json,
      releases_meta_json,
      source,
      title,
      poster_path,
      release_year,
      vote_average,
      genres_json,
      last_checked_at,
      expires_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(indexer_scope, media_type, tmdb_id)
    DO UPDATE SET
      status = excluded.status,
      result_count = excluded.result_count,
      max_seeders = excluded.max_seeders,
      qualities_json = excluded.qualities_json,
      languages_json = excluded.languages_json,
      seasons_json = excluded.seasons_json,
      releases_meta_json = excluded.releases_meta_json,
      source = excluded.source,
      title = COALESCE(excluded.title, indexer_availability.title),
      poster_path = COALESCE(excluded.poster_path, indexer_availability.poster_path),
      release_year = COALESCE(excluded.release_year, indexer_availability.release_year),
      vote_average = COALESCE(excluded.vote_average, indexer_availability.vote_average),
      genres_json = COALESCE(excluded.genres_json, indexer_availability.genres_json),
      last_checked_at = excluded.last_checked_at,
      expires_at = excluded.expires_at,
      updated_at = datetime('now')
    `,
  ).run(
    scope,
    mediaType,
    tmdbId,
    status,
    results.length,
    maxSeeders,
    JSON.stringify(qualities),
    JSON.stringify(languages),
    seasons ? JSON.stringify(seasons) : null,
    JSON.stringify(releasesMeta),
    source,
    tmdbMeta?.title ?? null,
    tmdbMeta?.posterPath ?? null,
    tmdbMeta?.releaseYear ?? null,
    tmdbMeta?.voteAverage ?? null,
    tmdbMeta?.genres ? JSON.stringify(tmdbMeta.genres) : null,
    lastCheckedAt,
    expiresAt,
  );

  return {
    mediaType,
    tmdbId,
    status,
    matchesUserFilters: status === 'available',
    resultCount: results.length,
    maxSeeders,
    qualities,
    languages,
    ...(seasons ? { seasons } : {}),
    source,
    lastCheckedAt,
    expiresAt,
  };
}

function rowToSummary(
  row: AvailabilityRow,
  settings?: IndexerSettings | null,
  matchesFilter?: ReleaseFilterPredicate,
): IndexerAvailabilitySummary {
  const qualities = safeParseJsonArray<string>(row.qualities_json);
  const languages = safeParseJsonArray<string>(row.languages_json);
  const seasons = row.seasons_json ? safeParseJsonArray<number>(row.seasons_json) : undefined;
  const releasesMeta = safeParseJsonArray<CompactReleaseMeta>(row.releases_meta_json);

  let matchesUserFilters = row.status === 'available';
  if (row.status === 'available' && settings && matchesFilter && releasesMeta.length > 0) {
    matchesUserFilters = releasesMeta.some((release) => matchesFilter(release, settings));
  }

  return {
    mediaType: row.media_type,
    tmdbId: Number(row.tmdb_id),
    status: row.status,
    matchesUserFilters,
    resultCount: Number(row.result_count) || 0,
    maxSeeders:
      row.max_seeders !== null && row.max_seeders !== undefined ? Number(row.max_seeders) : null,
    qualities,
    languages,
    ...(seasons && seasons.length > 0 ? { seasons } : {}),
    source: row.source,
    lastCheckedAt: row.last_checked_at,
    expiresAt: row.expires_at ?? null,
  };
}

/**
 * Fetches availability for a single movie or series.
 */
export function getAvailabilityEntry(
  indexerUrl: string | null | undefined,
  mediaType: 'movie' | 'series',
  tmdbId: number,
  settings?: IndexerSettings | null,
  matchesFilter?: ReleaseFilterPredicate,
): IndexerAvailabilitySummary | null {
  const scope = computeIndexerScope(indexerUrl);
  const row = db
    .prepare(
      `
      SELECT indexer_scope, media_type, tmdb_id, status, result_count, max_seeders,
             qualities_json, languages_json, seasons_json, releases_meta_json,
             source, title, poster_path, release_year, vote_average, genres_json,
             last_checked_at, expires_at
      FROM indexer_availability
      WHERE indexer_scope = ? AND media_type = ? AND tmdb_id = ?
      `,
    )
    .get(scope, mediaType, tmdbId) as AvailabilityRow | undefined;

  if (!row) return null;
  return rowToSummary(row, settings, matchesFilter);
}

/**
 * Batch lookup for a list of catalog items, returning a map keyed by `${type}:${tmdbId}`.
 */
export function getAvailabilityBatch(
  indexerUrl: string | null | undefined,
  items: AvailabilityBatchItemQuery[],
  settings?: IndexerSettings | null,
  matchesFilter?: ReleaseFilterPredicate,
): Record<string, IndexerAvailabilitySummary> {
  if (!Array.isArray(items) || items.length === 0) {
    return {};
  }

  const scope = computeIndexerScope(indexerUrl);
  const movieIds = Array.from(
    new Set(
      items
        .filter((i) => i.type === 'movie' && Number.isFinite(Number(i.tmdbId)))
        .map((i) => Number(i.tmdbId)),
    ),
  );
  const seriesIds = Array.from(
    new Set(
      items
        .filter((i) => i.type === 'series' && Number.isFinite(Number(i.tmdbId)))
        .map((i) => Number(i.tmdbId)),
    ),
  );

  const result: Record<string, IndexerAvailabilitySummary> = {};

  const queryType = (mediaType: 'movie' | 'series', ids: number[]) => {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `
        SELECT indexer_scope, media_type, tmdb_id, status, result_count, max_seeders,
               qualities_json, languages_json, seasons_json, releases_meta_json,
               source, title, poster_path, release_year, vote_average, genres_json,
               last_checked_at, expires_at
        FROM indexer_availability
        WHERE indexer_scope = ? AND media_type = ? AND tmdb_id IN (${placeholders})
        `,
      )
      .all(scope, mediaType, ...ids) as unknown as AvailabilityRow[];

    for (const row of rows) {
      const summary = rowToSummary(row, settings, matchesFilter);
      result[`${summary.mediaType}:${summary.tmdbId}`] = summary;
    }
  };

  queryType('movie', movieIds);
  queryType('series', seriesIds);

  // Queue missing or expired items for background prefetching
  const nowMs = Date.now();
  const candidates: AvailabilityBatchItemQuery[] = [];
  for (const item of items) {
    const key = `${item.type}:${Number(item.tmdbId)}`;
    const existing = result[key];
    const isExpired =
      existing?.status === 'unavailable' &&
      existing.expiresAt !== null &&
      new Date(existing.expiresAt).getTime() <= nowMs;
    if (!existing || isExpired) {
      candidates.push({ type: item.type, tmdbId: Number(item.tmdbId) });
    }
  }
  if (candidates.length > 0) {
    enqueuePrefetchCandidates(indexerUrl, candidates);
  }

  return result;
}

/**
 * Normalizes a raw Torznab imdbid attribute into `ttXXXXXXX` format.
 */
export function normalizeImdbId(raw?: string | number | null): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim().toLowerCase();
  if (!trimmed) return null;
  const ttMatch = /^tt(\d{5,10})$/.exec(trimmed);
  if (ttMatch?.[1]) {
    return `tt${ttMatch[1]}`;
  }
  const numMatch = /^(\d{5,10})$/.exec(trimmed);
  if (numMatch?.[1]) {
    return `tt${numMatch[1].padStart(7, '0')}`;
  }
  return null;
}

export function getMappedTmdbId(imdbId: string, mediaType: 'movie' | 'series'): number | null {
  const normalized = normalizeImdbId(imdbId);
  if (!normalized) return null;
  const row = db
    .prepare('SELECT tmdb_id FROM imdb_tmdb_map WHERE imdb_id = ? AND media_type = ?')
    .get(normalized, mediaType) as { tmdb_id: number } | undefined;
  return row ? Number(row.tmdb_id) : null;
}

export function saveImdbTmdbMapping(
  imdbId: string,
  mediaType: 'movie' | 'series',
  tmdbId: number,
): void {
  const normalized = normalizeImdbId(imdbId);
  if (!normalized || !Number.isFinite(tmdbId) || tmdbId <= 0) return;
  db.prepare(
    `
    INSERT INTO imdb_tmdb_map (imdb_id, media_type, tmdb_id, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(imdb_id, media_type)
    DO UPDATE SET tmdb_id = excluded.tmdb_id, updated_at = datetime('now')
    `,
  ).run(normalized, mediaType, tmdbId);
}

export function normalizeTitleForMatch(title: string): string {
  return String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractTitleAndYearFromRelease(releaseTitle: string): {
  cleanTitle: string;
  year: number | null;
} {
  const raw = String(releaseTitle || '');
  // Stop before season/episode marker (S01, S01E02) or quality/source tags or year
  const yearMatch = /(?:^|[\s._\-[\]()])((?:19|20)\d{2})(?:$|[\s._\-[\]()])/.exec(raw);
  const year = yearMatch?.[1] ? Number(yearMatch[1]) : null;

  let cutoffIndex = raw.length;
  const markers = [
    /(?:^|[\s._\-[\]()])(?:19|20)\d{2}(?:$|[\s._\-[\]()])/,
    /(?:^|[\s._\-[\]()])s\d{1,3}(?:e\d{1,4})?(?:$|[\s._\-[\]()])/i,
    /(?:^|[\s._\-[\]()])(?:2160p|1080p|720p|480p|4k|uhd|web-?dl|webrip|bluray|remux|hdtv)(?:$|[\s._\-[\]()])/i,
  ];
  for (const regex of markers) {
    const match = regex.exec(raw);
    if (match && match.index < cutoffIndex) {
      cutoffIndex = match.index;
    }
  }

  const cleanTitle = normalizeTitleForMatch(raw.slice(0, cutoffIndex));
  return { cleanTitle, year };
}

/**
 * Fallback lookup matching a release title (+ optional year) against media
 * already stored in `indexer_availability`.
 */
export function findTmdbIdByTitleAndYear(
  mediaType: 'movie' | 'series',
  releaseTitle: string,
): number | null {
  const { cleanTitle, year } = extractTitleAndYearFromRelease(releaseTitle);
  if (!cleanTitle || cleanTitle.length < 2) return null;

  const rows = db
    .prepare(
      `
      SELECT DISTINCT tmdb_id, title, release_year
      FROM indexer_availability
      WHERE media_type = ? AND title IS NOT NULL
      `,
    )
    .all(mediaType) as Array<{ tmdb_id: number; title: string; release_year: number | null }>;

  for (const row of rows) {
    if (normalizeTitleForMatch(row.title) !== cleanTitle) continue;
    if (year && row.release_year && Math.abs(row.release_year - year) > 1) {
      continue;
    }
    return Number(row.tmdb_id);
  }
  return null;
}

/**
 * Merges newly observed RSS releases into the availability cache without
 * discarding previously known qualities, languages, or seasons.
 */
export function mergeRssAvailabilityResults({
  indexerUrl,
  mediaType,
  tmdbId,
  results,
  tmdbMeta,
}: Omit<RecordAvailabilityParams, 'source'>): IndexerAvailabilitySummary {
  if (results.length === 0) {
    return recordAvailabilityFromResults({
      indexerUrl,
      mediaType,
      tmdbId,
      results,
      source: 'rss',
      tmdbMeta,
    });
  }

  const scope = computeIndexerScope(indexerUrl);
  const existing = db
    .prepare(
      `
      SELECT indexer_scope, media_type, tmdb_id, status, result_count, max_seeders,
             qualities_json, languages_json, seasons_json, releases_meta_json,
             source, title, poster_path, release_year, vote_average, genres_json,
             last_checked_at, expires_at
      FROM indexer_availability
      WHERE indexer_scope = ? AND media_type = ? AND tmdb_id = ?
      `,
    )
    .get(scope, mediaType, tmdbId) as AvailabilityRow | undefined;

  if (!existing) {
    return recordAvailabilityFromResults({
      indexerUrl,
      mediaType,
      tmdbId,
      results,
      source: 'rss',
      tmdbMeta,
    });
  }

  const existingMeta = safeParseJsonArray<CompactReleaseMeta>(existing.releases_meta_json);
  const newMeta = toCompactReleasesMeta(results);
  const byGuid = new Map<string, CompactReleaseMeta>();
  for (const item of [...existingMeta, ...newMeta]) {
    const key = item.guid || item.link || item.title;
    if (key) byGuid.set(key, item);
  }
  const mergedMeta = Array.from(byGuid.values()).slice(-MAX_STORED_RELEASES_META);

  const mergedQualities = extractUniqueStrings([
    ...safeParseJsonArray<string>(existing.qualities_json),
    ...results.map((r) => r.quality),
  ]);
  const mergedLanguages = extractUniqueStrings([
    ...safeParseJsonArray<string>(existing.languages_json),
    ...results.map((r) => r.language),
  ]);
  const existingSeasons = safeParseJsonArray<number>(existing.seasons_json);
  const newSeasons = extractUniqueSeasons(results) || [];
  const mergedSeasons =
    mediaType === 'series'
      ? Array.from(new Set([...existingSeasons, ...newSeasons])).sort((a, b) => a - b)
      : null;

  const newMaxSeeders = computeMaxSeeders(results);
  const mergedMaxSeeders =
    existing.max_seeders !== null && newMaxSeeders !== null
      ? Math.max(Number(existing.max_seeders), newMaxSeeders)
      : (newMaxSeeders ?? existing.max_seeders ?? null);

  const lastCheckedAt = new Date().toISOString();
  const resultCount = Math.max(Number(existing.result_count) || 0, mergedMeta.length);

  db.prepare(
    `
    UPDATE indexer_availability
    SET status = 'available',
        result_count = ?,
        max_seeders = ?,
        qualities_json = ?,
        languages_json = ?,
        seasons_json = ?,
        releases_meta_json = ?,
        source = 'rss',
        title = COALESCE(?, title),
        poster_path = COALESCE(?, poster_path),
        release_year = COALESCE(?, release_year),
        vote_average = COALESCE(?, vote_average),
        genres_json = COALESCE(?, genres_json),
        last_checked_at = ?,
        expires_at = NULL,
        updated_at = datetime('now')
    WHERE indexer_scope = ? AND media_type = ? AND tmdb_id = ?
    `,
  ).run(
    resultCount,
    mergedMaxSeeders,
    JSON.stringify(mergedQualities),
    JSON.stringify(mergedLanguages),
    mergedSeasons && mergedSeasons.length > 0 ? JSON.stringify(mergedSeasons) : null,
    JSON.stringify(mergedMeta),
    tmdbMeta?.title ?? null,
    tmdbMeta?.posterPath ?? null,
    tmdbMeta?.releaseYear ?? null,
    tmdbMeta?.voteAverage ?? null,
    tmdbMeta?.genres ? JSON.stringify(tmdbMeta.genres) : null,
    lastCheckedAt,
    scope,
    mediaType,
    tmdbId,
  );

  return {
    mediaType,
    tmdbId,
    status: 'available',
    matchesUserFilters: true,
    resultCount,
    maxSeeders: mergedMaxSeeders,
    qualities: mergedQualities,
    languages: mergedLanguages,
    ...(mergedSeasons && mergedSeasons.length > 0 ? { seasons: mergedSeasons } : {}),
    source: 'rss',
    lastCheckedAt,
    expiresAt: null,
  };
}

export interface AvailableCatalogQuery {
  type?: 'all' | 'movie' | 'series';
  page?: number;
  limit?: number;
  q?: string;
  genre?: string;
  yearFrom?: number;
  yearTo?: number;
  minRating?: number;
  sort?: 'updated' | 'rating' | 'year';
}

/**
 * Queries SQLite directly for locally cached available media matching the
 * user's indexer filters and catalog filter criteria, avoiding TMDB pagination gaps.
 */
export function queryAvailableCatalog(
  indexerUrl: string | null | undefined,
  query: AvailableCatalogQuery,
  settings?: IndexerSettings | null,
  matchesFilter?: ReleaseFilterPredicate,
): Omit<AvailabilityCatalogResponse, 'ok'> {
  const scope = computeIndexerScope(indexerUrl);
  const type = query.type === 'movie' || query.type === 'series' ? query.type : 'all';
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 24));
  const searchQuery = String(query.q || '')
    .trim()
    .toLowerCase();
  const genreFilter =
    query.genre && query.genre !== 'all' ? String(query.genre).trim().toLowerCase() : null;
  const yearFrom =
    typeof query.yearFrom === 'number' && Number.isFinite(query.yearFrom) && query.yearFrom > 0
      ? query.yearFrom
      : null;
  const yearTo =
    typeof query.yearTo === 'number' && Number.isFinite(query.yearTo) && query.yearTo > 0
      ? query.yearTo
      : null;
  const minRating =
    typeof query.minRating === 'number' && Number.isFinite(query.minRating) && query.minRating > 0
      ? query.minRating
      : null;

  const whereClauses = ['indexer_scope = ?', "status = 'available'"];
  const params: Array<string | number> = [scope];
  if (type !== 'all') {
    whereClauses.push('media_type = ?');
    params.push(type);
  }

  let orderBy = 'last_checked_at DESC';
  if (query.sort === 'rating') {
    orderBy = 'COALESCE(vote_average, 0) DESC, last_checked_at DESC';
  } else if (query.sort === 'year') {
    orderBy = 'COALESCE(release_year, 0) DESC, last_checked_at DESC';
  }

  const rows = db
    .prepare(
      `
      SELECT indexer_scope, media_type, tmdb_id, status, result_count, max_seeders,
             qualities_json, languages_json, seasons_json, releases_meta_json,
             source, title, poster_path, release_year, vote_average, genres_json,
             last_checked_at, expires_at
      FROM indexer_availability
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY ${orderBy}
      `,
    )
    .all(...params) as unknown as AvailabilityRow[];

  const matchedItems: AvailabilityCatalogItem[] = [];

  for (const row of rows) {
    const summary = rowToSummary(row, settings, matchesFilter);
    if (!summary.matchesUserFilters) continue;

    const title = row.title || `${row.media_type === 'series' ? 'Série' : 'Film'} #${row.tmdb_id}`;
    if (searchQuery && !title.toLowerCase().includes(searchQuery)) {
      continue;
    }

    const genres = safeParseJsonArray<string>(row.genres_json);
    if (genreFilter && !genres.some((g) => g.toLowerCase() === genreFilter)) {
      continue;
    }

    const year = row.release_year ? Number(row.release_year) : 0;
    if (yearFrom && (year <= 0 || year < yearFrom)) continue;
    if (yearTo && (year <= 0 || year > yearTo)) continue;

    const rating =
      row.vote_average !== null && row.vote_average !== undefined
        ? Number(Number(row.vote_average).toFixed(1))
        : 0;
    if (minRating && rating < minRating) continue;

    matchedItems.push({
      type: row.media_type,
      tmdbId: Number(row.tmdb_id),
      title,
      posterPath: row.poster_path ?? null,
      year,
      rating,
      genres,
      availability: summary,
    });
  }

  const total = matchedItems.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const offset = (page - 1) * limit;
  const items = matchedItems.slice(offset, offset + limit);

  return {
    items,
    page,
    limit,
    total,
    totalPages,
  };
}

const MAX_PREFETCH_QUEUE_PER_SCOPE = 500;
const REVALIDATE_AVAILABLE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const prefetchQueues = new Map<string, Set<string>>();

export function enqueuePrefetchCandidates(
  indexerUrl: string | null | undefined,
  items: AvailabilityBatchItemQuery[],
): void {
  const scope = computeIndexerScope(indexerUrl);
  let queue = prefetchQueues.get(scope);
  if (!queue) {
    queue = new Set<string>();
    prefetchQueues.set(scope, queue);
  }
  for (const item of items) {
    if (queue.size >= MAX_PREFETCH_QUEUE_PER_SCOPE) break;
    if (
      (item.type === 'movie' || item.type === 'series') &&
      Number.isFinite(item.tmdbId) &&
      item.tmdbId > 0
    ) {
      queue.add(`${item.type}:${Number(item.tmdbId)}`);
    }
  }
}

export function getPrefetchQueueSize(indexerUrl?: string | null): number {
  return prefetchQueues.get(computeIndexerScope(indexerUrl))?.size ?? 0;
}

export function clearPrefetchQueues(): void {
  prefetchQueues.clear();
}

function needsCheck(
  scope: string,
  mediaType: 'movie' | 'series',
  tmdbId: number,
  nowMs: number,
): boolean {
  const row = db
    .prepare(
      `
      SELECT status, expires_at
      FROM indexer_availability
      WHERE indexer_scope = ? AND media_type = ? AND tmdb_id = ?
      `,
    )
    .get(scope, mediaType, tmdbId) as { status: string; expires_at: string | null } | undefined;

  if (!row) return true;
  if (row.status === 'unavailable' && row.expires_at) {
    return new Date(row.expires_at).getTime() <= nowMs;
  }
  return false;
}

/**
 * Picks the highest-priority media item to prefetch next:
 * 1. Wishlist items not yet cached or expired
 * 2. Catalog items seen in Home/Search not yet cached or expired
 * 3. Oldest `available` entry > 7 days for gentle revalidation
 */
export function pickNextPrefetchCandidate(
  indexerUrl: string | null | undefined,
  wishlistItems: Array<Pick<WishListItem, 'type' | 'tmdb'>> = [],
  nowMs: number = Date.now(),
  options?: { wishlistOnly?: boolean; mediaTypes?: Array<'movie' | 'series'> },
): AvailabilityBatchItemQuery | null {
  const scope = computeIndexerScope(indexerUrl);
  const allowedTypes = new Set<'movie' | 'series'>(
    options?.mediaTypes && options.mediaTypes.length > 0 ? options.mediaTypes : ['movie', 'series'],
  );

  for (const item of wishlistItems) {
    if (!allowedTypes.has(item.type)) continue;
    if (needsCheck(scope, item.type, item.tmdb, nowMs)) {
      return { type: item.type, tmdbId: item.tmdb };
    }
  }

  if (options?.wishlistOnly) {
    return null;
  }

  const queue = prefetchQueues.get(scope);
  if (queue && queue.size > 0) {
    for (const key of Array.from(queue)) {
      const [rawType, rawId] = key.split(':');
      const mediaType = rawType === 'series' ? 'series' : 'movie';
      if (!allowedTypes.has(mediaType)) continue;
      queue.delete(key);
      const tmdbId = Number(rawId);
      if (Number.isFinite(tmdbId) && tmdbId > 0 && needsCheck(scope, mediaType, tmdbId, nowMs)) {
        return { type: mediaType, tmdbId };
      }
    }
  }

  const staleThresholdIso = new Date(nowMs - REVALIDATE_AVAILABLE_AFTER_MS).toISOString();
  let staleRow: { media_type: 'movie' | 'series'; tmdb_id: number } | undefined;
  if (allowedTypes.size === 1) {
    const onlyType = Array.from(allowedTypes)[0];
    staleRow = db
      .prepare(
        `
        SELECT media_type, tmdb_id
        FROM indexer_availability
        WHERE indexer_scope = ? AND status = 'available' AND media_type = ? AND last_checked_at < ?
        ORDER BY last_checked_at ASC
        LIMIT 1
        `,
      )
      .get(scope, onlyType, staleThresholdIso) as
      { media_type: 'movie' | 'series'; tmdb_id: number } | undefined;
  } else {
    staleRow = db
      .prepare(
        `
        SELECT media_type, tmdb_id
        FROM indexer_availability
        WHERE indexer_scope = ? AND status = 'available' AND last_checked_at < ?
        ORDER BY last_checked_at ASC
        LIMIT 1
        `,
      )
      .get(scope, staleThresholdIso) as
      { media_type: 'movie' | 'series'; tmdb_id: number } | undefined;
  }

  if (staleRow) {
    return { type: staleRow.media_type, tmdbId: Number(staleRow.tmdb_id) };
  }

  return null;
}

export function getAvailabilityStats(indexerUrl?: string | null): AvailabilityCacheStats {
  const scope = computeIndexerScope(indexerUrl);
  const row = db
    .prepare(
      `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available,
        SUM(CASE WHEN status = 'unavailable' THEN 1 ELSE 0 END) AS unavailable,
        MAX(last_checked_at) AS lastUpdatedAt
      FROM indexer_availability
      WHERE indexer_scope = ?
      `,
    )
    .get(scope) as {
    total: number;
    available: number | null;
    unavailable: number | null;
    lastUpdatedAt: string | null;
  };

  return {
    total: Number(row?.total) || 0,
    available: Number(row?.available) || 0,
    unavailable: Number(row?.unavailable) || 0,
    lastUpdatedAt: row?.lastUpdatedAt ?? null,
  };
}

export function clearAvailabilityCache(indexerUrl?: string | null): number {
  const scope = computeIndexerScope(indexerUrl);
  prefetchQueues.delete(scope);
  const info = db.prepare('DELETE FROM indexer_availability WHERE indexer_scope = ?').run(scope);
  return Number(info.changes) || 0;
}

export function hasAvailabilityMetadata(
  indexerUrl: string | null | undefined,
  mediaType: 'movie' | 'series',
  tmdbId: number,
): boolean {
  const scope = computeIndexerScope(indexerUrl);
  const row = db
    .prepare(
      `
      SELECT title
      FROM indexer_availability
      WHERE indexer_scope = ? AND media_type = ? AND tmdb_id = ?
      `,
    )
    .get(scope, mediaType, tmdbId) as { title: string | null } | undefined;
  return Boolean(row?.title);
}

export function updateAvailabilityTmdbMeta(
  indexerUrl: string | null | undefined,
  mediaType: 'movie' | 'series',
  tmdbId: number,
  tmdbMeta: AvailabilityTmdbMetadata,
): void {
  const scope = computeIndexerScope(indexerUrl);
  db.prepare(
    `
    UPDATE indexer_availability
    SET title = COALESCE(?, title),
        poster_path = COALESCE(?, poster_path),
        release_year = COALESCE(?, release_year),
        vote_average = COALESCE(?, vote_average),
        genres_json = COALESCE(?, genres_json)
    WHERE indexer_scope = ? AND media_type = ? AND tmdb_id = ?
    `,
  ).run(
    tmdbMeta.title ?? null,
    tmdbMeta.posterPath ?? null,
    tmdbMeta.releaseYear ?? null,
    tmdbMeta.voteAverage ?? null,
    tmdbMeta.genres ? JSON.stringify(tmdbMeta.genres) : null,
    scope,
    mediaType,
    tmdbId,
  );
}

export function deleteAvailabilityEntry(
  indexerUrl: string | null | undefined,
  mediaType: 'movie' | 'series',
  tmdbId: number,
): void {
  const scope = computeIndexerScope(indexerUrl);
  db.prepare(
    'DELETE FROM indexer_availability WHERE indexer_scope = ? AND media_type = ? AND tmdb_id = ?',
  ).run(scope, mediaType, tmdbId);
}

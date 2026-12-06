import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initDB, resetDatabase } from '../../../server/modules/db';
import {
  clearAvailabilityCache,
  clearPrefetchQueues,
  computeIndexerScope,
  computeNegativeExpiresAt,
  deleteAvailabilityEntry,
  extractTitleAndYearFromRelease,
  findTmdbIdByTitleAndYear,
  getAvailabilityBatch,
  getAvailabilityEntry,
  getMappedTmdbId,
  hasAvailabilityMetadata,
  mergeRssAvailabilityResults,
  normalizeImdbId,
  pickNextPrefetchCandidate,
  queryAvailableCatalog,
  recordAvailabilityFromResults,
  saveImdbTmdbMapping,
  updateAvailabilityTmdbMeta,
} from '../../../server/modules/availabilityCache';
import { matchesIndexerFilters } from '../../../server/modules/indexer';
import type { IndexerMovieResult, IndexerSeriesResult } from '../../../common/indexer';
import type { IndexerSettings } from '../../../common/settings';

describe('availabilityCache module', () => {
  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    clearPrefetchQueues();
  });

  it('computes deterministic normalized indexer scopes', () => {
    expect(computeIndexerScope(null)).toBe('default');
    expect(computeIndexerScope('')).toBe('default');
    expect(computeIndexerScope('https://Indexer.Example.com/api/')).toBe(
      computeIndexerScope('https://indexer.example.com/api'),
    );
    expect(computeIndexerScope('https://indexer-a.example.com')).not.toBe(
      computeIndexerScope('https://indexer-b.example.com'),
    );
  });

  it('computes adaptive negative TTL (24h for recent, 7d for older)', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    const recentExpiry = new Date(computeNegativeExpiresAt(2026, now)).getTime();
    const prevYearExpiry = new Date(computeNegativeExpiresAt(2025, now)).getTime();
    const oldExpiry = new Date(computeNegativeExpiresAt(2015, now)).getTime();

    expect(recentExpiry - now.getTime()).toBe(24 * 60 * 60 * 1000);
    expect(prevYearExpiry - now.getTime()).toBe(24 * 60 * 60 * 1000);
    expect(oldExpiry - now.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('records and retrieves movie availability with user filter evaluation', () => {
    const url = 'https://indexer.example.com/torznab';
    const results: IndexerMovieResult[] = [
      {
        title: 'Inception.2010.1080p.MULTI.WEB-DL',
        link: 'https://indexer.example.com/dl/1',
        guid: 'guid-1',
        quality: '1080p',
        language: 'MULTI',
        seeders: 15,
        size: 4 * 1024 * 1024 * 1024,
      },
      {
        title: 'Inception.2010.720p.VOSTFR.HDTV',
        link: 'https://indexer.example.com/dl/2',
        guid: 'guid-2',
        quality: '720p',
        language: 'VOSTFR',
        seeders: 3,
        size: 1.5 * 1024 * 1024 * 1024,
      },
    ];

    const recorded = recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 27205,
      results,
      source: 'manual_search',
      tmdbMeta: {
        title: 'Inception',
        releaseYear: 2010,
        voteAverage: 8.4,
        genres: ['Sci-Fi', 'Action'],
      },
    });

    expect(recorded.status).toBe('available');
    expect(recorded.resultCount).toBe(2);
    expect(recorded.maxSeeders).toBe(15);
    expect(recorded.qualities).toEqual(['1080p', '720p']);
    expect(recorded.languages).toEqual(['MULTI', 'VOSTFR']);
    expect(recorded.expiresAt).toBeNull();

    const strictSettings: IndexerSettings = {
      url,
      token: 'tok',
      qualities: ['2160p'],
      languages: ['VFF'],
      autoDownload: false,
    };
    const strictEntry = getAvailabilityEntry(
      url,
      'movie',
      27205,
      strictSettings,
      matchesIndexerFilters,
    );
    expect(strictEntry?.status).toBe('available');
    expect(strictEntry?.matchesUserFilters).toBe(false);

    const relaxedSettings: IndexerSettings = {
      url,
      token: 'tok',
      qualities: ['1080p'],
      languages: ['MULTI'],
      autoDownload: false,
    };
    const relaxedEntry = getAvailabilityEntry(
      url,
      'movie',
      27205,
      relaxedSettings,
      matchesIndexerFilters,
    );
    expect(relaxedEntry?.matchesUserFilters).toBe(true);
  });

  it('records negative availability and extracts series seasons in batch lookup', () => {
    const url = 'https://indexer.example.com/torznab';

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 999,
      results: [],
      source: 'manual_search',
      tmdbMeta: { title: 'Unreleased Movie', releaseYear: new Date().getUTCFullYear() },
    });

    const seriesResults: IndexerSeriesResult[] = [
      {
        title: 'Severance.S01.1080p.MULTI',
        link: 'https://indexer.example.com/dl/s1',
        guid: 'guid-s1',
        quality: '1080p',
        language: 'MULTI',
        seeders: 25,
        seasonNumber: 1,
      },
      {
        title: 'Severance.S02E01.2160p.VOSTFR',
        link: 'https://indexer.example.com/dl/s2e1',
        guid: 'guid-s2',
        quality: '2160p',
        language: 'VOSTFR',
        seeders: 40,
        seasonNumber: 2,
        episodeNumber: 1,
      },
    ];

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'series',
      tmdbId: 95396,
      results: seriesResults,
      source: 'manual_search',
    });

    const batch = getAvailabilityBatch(url, [
      { type: 'movie', tmdbId: 999 },
      { type: 'series', tmdbId: 95396 },
      { type: 'movie', tmdbId: 123456 },
    ]);

    expect(batch['movie:999']?.status).toBe('unavailable');
    expect(batch['movie:999']?.matchesUserFilters).toBe(false);
    expect(batch['movie:999']?.expiresAt).toBeTruthy();

    expect(batch['series:95396']?.status).toBe('available');
    expect(batch['series:95396']?.seasons).toEqual([1, 2]);
    expect(batch['series:95396']?.maxSeeders).toBe(40);

    expect(batch['movie:123456']).toBeUndefined();
  });

  it('normalizes and persists imdb -> tmdb mappings', () => {
    expect(normalizeImdbId('tt0133093')).toBe('tt0133093');
    expect(normalizeImdbId('0133093')).toBe('tt0133093');
    expect(normalizeImdbId('133093')).toBe('tt0133093');
    expect(normalizeImdbId('invalid')).toBeNull();

    saveImdbTmdbMapping('0133093', 'movie', 603);
    expect(getMappedTmdbId('tt0133093', 'movie')).toBe(603);
    expect(getMappedTmdbId('tt0133093', 'series')).toBeNull();
  });

  it('matches release titles and years against cached media metadata', () => {
    const url = 'https://indexer.example.com/torznab';
    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 603,
      results: [],
      source: 'manual_search',
      tmdbMeta: { title: 'The Matrix', releaseYear: 1999 },
    });

    const parsed = extractTitleAndYearFromRelease('The.Matrix.1999.1080p.MULTI.BluRay');
    expect(parsed).toEqual({ cleanTitle: 'the matrix', year: 1999 });
    expect(findTmdbIdByTitleAndYear('movie', 'The.Matrix.1999.1080p.MULTI.BluRay')).toBe(603);
    expect(findTmdbIdByTitleAndYear('movie', 'The.Matrix.2021.1080p.WEB')).toBeNull();
  });

  it('merges RSS releases into existing availability without losing prior qualities or seasons', () => {
    const url = 'https://indexer.example.com/torznab';

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'series',
      tmdbId: 1396,
      results: [
        {
          title: 'Breaking.Bad.S01.1080p.VFF',
          link: 'https://indexer.example.com/1',
          guid: 'bb-s1',
          quality: '1080p',
          language: 'VFF',
          seeders: 10,
          seasonNumber: 1,
        },
      ],
      source: 'manual_search',
    });

    const merged = mergeRssAvailabilityResults({
      indexerUrl: url,
      mediaType: 'series',
      tmdbId: 1396,
      results: [
        {
          title: 'Breaking.Bad.S02.2160p.MULTI',
          link: 'https://indexer.example.com/2',
          guid: 'bb-s2',
          quality: '2160p',
          language: 'MULTI',
          seeders: 30,
          seasonNumber: 2,
        },
      ],
    });

    expect(merged.status).toBe('available');
    expect(merged.qualities).toEqual(['1080p', '2160p']);
    expect(merged.languages).toEqual(['VFF', 'MULTI']);
    expect(merged.seasons).toEqual([1, 2]);
    expect(merged.maxSeeders).toBe(30);
    expect(merged.resultCount).toBe(2);
    expect(merged.expiresAt).toBeNull();
  });

  it('queries available catalog with type, search, genre, rating, and pagination filters', () => {
    const url = 'https://indexer.example.com/torznab';

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 603,
      results: [
        {
          title: 'The.Matrix.1999.1080p.MULTI',
          link: 'https://indexer.example.com/1',
          guid: 'm-1',
          quality: '1080p',
          language: 'MULTI',
          seeders: 20,
        },
      ],
      source: 'manual_search',
      tmdbMeta: {
        title: 'The Matrix',
        posterPath: '/matrix.jpg',
        releaseYear: 1999,
        voteAverage: 8.7,
        genres: ['Action', 'Sci-Fi'],
      },
    });

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'series',
      tmdbId: 1396,
      results: [
        {
          title: 'Breaking.Bad.S01.1080p.VFF',
          link: 'https://indexer.example.com/2',
          guid: 's-1',
          quality: '1080p',
          language: 'VFF',
          seeders: 30,
          seasonNumber: 1,
        },
      ],
      source: 'manual_search',
      tmdbMeta: {
        title: 'Breaking Bad',
        posterPath: '/bb.jpg',
        releaseYear: 2008,
        voteAverage: 9.5,
        genres: ['Drama', 'Crime'],
      },
    });

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 9999,
      results: [],
      source: 'manual_search',
      tmdbMeta: { title: 'Unavailable Film', releaseYear: 2024, voteAverage: 5.0 },
    });

    const all = queryAvailableCatalog(url, { type: 'all', sort: 'rating' });
    expect(all.total).toBe(2);
    expect(all.items.map((i) => i.tmdbId)).toEqual([1396, 603]);

    const moviesSciFi = queryAvailableCatalog(url, {
      type: 'movie',
      genre: 'Sci-Fi',
      minRating: 8,
      q: 'matrix',
    });
    expect(moviesSciFi.total).toBe(1);
    expect(moviesSciFi.items[0].title).toBe('The Matrix');
    expect(moviesSciFi.items[0].posterPath).toBe('/matrix.jpg');

    const paginated = queryAvailableCatalog(url, { page: 2, limit: 1, sort: 'rating' });
    expect(paginated.total).toBe(2);
    expect(paginated.totalPages).toBe(2);
    expect(paginated.items).toHaveLength(1);
    expect(paginated.items[0].tmdbId).toBe(603);
  });

  it('supports metadata backfill, deletion, and stale available revalidation', () => {
    const url = 'https://indexer.example.com/torznab';

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'series',
      tmdbId: 53179,
      results: [
        {
          title: 'Show.S01.1080p',
          link: 'https://idx/1',
          guid: 's-53179',
          quality: '1080p',
          seeders: 10,
          seasonNumber: 1,
        },
      ],
      source: 'rss',
    });

    expect(hasAvailabilityMetadata(url, 'series', 53179)).toBe(false);
    updateAvailabilityTmdbMeta(url, 'series', 53179, {
      title: 'Resolved Show',
      posterPath: '/show.jpg',
      releaseYear: 2020,
      voteAverage: 8.1,
      genres: ['Drama'],
    });
    expect(hasAvailabilityMetadata(url, 'series', 53179)).toBe(true);

    // 8 days later: should be picked as stale available entry for revalidation
    const futureMs = Date.now() + 8 * 24 * 60 * 60 * 1000;
    const stale = pickNextPrefetchCandidate(url, [], futureMs);
    expect(stale).toEqual({ type: 'series', tmdbId: 53179 });

    deleteAvailabilityEntry(url, 'series', 53179);
    expect(getAvailabilityEntry(url, 'series', 53179)).toBeNull();
    expect(clearAvailabilityCache(url)).toBe(0);
  });
});

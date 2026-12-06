import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initDB, resetDatabase } from '../../../server/modules/db';
import { createUser, updateUser } from '../../../server/modules/user';
import { writeStore } from '../../../server/modules/db';
import {
  clearAvailabilityCache,
  clearPrefetchQueues,
  enqueuePrefetchCandidates,
  getAvailabilityStats,
  pickNextPrefetchCandidate,
  recordAvailabilityFromResults,
} from '../../../server/modules/availabilityCache';
import {
  getPrefetchQuotaStatus,
  normalizePrefetchConfig,
  resetPrefetchQuotaStates,
  runPrefetchTick,
} from '../../../server/modules/availabilityPrefetcher';
import * as indexerModule from '../../../server/modules/indexer';

vi.mock('../../../server/modules/indexer', async (importOriginal) => {
  const actual = await importOriginal<typeof indexerModule>();
  return {
    ...actual,
    searchMovieIndexer: vi.fn().mockResolvedValue([]),
    searchSeriesIndexer: vi.fn().mockResolvedValue([]),
  };
});

describe('availabilityPrefetcher module', () => {
  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    clearPrefetchQueues();
    resetPrefetchQuotaStates();
    vi.clearAllMocks();
  });

  it('normalizes prefetch config with safe minimums and defaults', () => {
    expect(normalizePrefetchConfig(null)).toEqual({
      enabled: false,
      intervalSeconds: 60,
      dailyLimit: 100,
    });
    expect(
      normalizePrefetchConfig({
        url: 'https://idx.test',
        token: 't',
        qualities: [],
        languages: [],
        prefetchEnabled: true,
        prefetchIntervalSeconds: 5,
        prefetchDailyLimit: 25,
      }),
    ).toEqual({
      enabled: true,
      intervalSeconds: 15,
      dailyLimit: 25,
    });
  });

  it('computes stats and clears availability cache by scope', () => {
    const url = 'https://indexer.example.com';
    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 100,
      results: [
        {
          title: 'Movie.1080p',
          link: 'https://idx/1',
          guid: 'g1',
          quality: '1080p',
          seeders: 5,
        },
      ],
      source: 'manual_search',
    });
    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 101,
      results: [],
      source: 'manual_search',
    });

    expect(getAvailabilityStats(url)).toMatchObject({
      total: 2,
      available: 1,
      unavailable: 1,
    });

    const deleted = clearAvailabilityCache(url);
    expect(deleted).toBe(2);
    expect(getAvailabilityStats(url).total).toBe(0);
  });

  it('prioritizes wishlist items over catalog queue', () => {
    const url = 'https://indexer.example.com';
    enqueuePrefetchCandidates(url, [{ type: 'movie', tmdbId: 200 }]);

    const candidate = pickNextPrefetchCandidate(url, [{ tmdb: 300, type: 'series' }]);
    expect(candidate).toEqual({ type: 'series', tmdbId: 300 });

    const nextCandidate = pickNextPrefetchCandidate(url, []);
    expect(nextCandidate).toEqual({ type: 'movie', tmdbId: 200 });
  });

  it('respects interval and daily quota when running prefetch ticks', async () => {
    const { user } = createUser('prefetchUser');
    const url = 'https://indexer.example.com';
    const indexerSettings = {
      url,
      token: 'tok',
      qualities: [],
      languages: [],
      prefetchEnabled: true,
      prefetchIntervalSeconds: 30,
      prefetchDailyLimit: 2,
    };
    writeStore('indexer', user.id, indexerSettings);
    user.settings.indexer = indexerSettings;
    updateUser(user);

    enqueuePrefetchCandidates(url, [
      { type: 'movie', tmdbId: 10 },
      { type: 'movie', tmdbId: 11 },
      { type: 'movie', tmdbId: 12 },
    ]);

    const t0 = new Date('2026-06-15T10:00:00.000Z');
    const processed1 = await runPrefetchTick(t0);
    expect(processed1).toBe(1);
    expect(indexerModule.searchMovieIndexer).toHaveBeenCalledWith(user.id, 10, 100, 0);

    // Too soon (10s < 30s interval)
    const t10s = new Date('2026-06-15T10:00:10.000Z');
    expect(await runPrefetchTick(t10s)).toBe(0);

    // After 35s: allowed, hits daily limit (2)
    // Mark 10 as cached so 11 is picked
    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 10,
      results: [],
      source: 'auto_prefetch',
    });
    const t35s = new Date('2026-06-15T10:00:35.000Z');
    const processed2 = await runPrefetchTick(t35s);
    expect(processed2).toBe(1);
    expect(indexerModule.searchMovieIndexer).toHaveBeenCalledWith(user.id, 11, 100, 0);

    // Quota reached (2/2): blocked even after 60s
    const t120s = new Date('2026-06-15T10:02:00.000Z');
    expect(await runPrefetchTick(t120s)).toBe(0);
    expect(getPrefetchQuotaStatus(user.settings.indexer, t120s).dailyUsed).toBe(2);
  });
});

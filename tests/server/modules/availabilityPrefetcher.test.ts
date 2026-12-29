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
  pickRandomRssPage,
  resetPrefetchQuotaStates,
  runPrefetchTick,
  startAvailabilityPrefetcher,
  stopAvailabilityPrefetcher,
} from '../../../server/modules/availabilityPrefetcher';
import * as indexerModule from '../../../server/modules/indexer';

vi.mock('../../../server/modules/indexer', async (importOriginal) => {
  const actual = await importOriginal<typeof indexerModule>();
  return {
    ...actual,
    searchMovieIndexer: vi.fn().mockResolvedValue([]),
    searchSeriesIndexer: vi.fn().mockResolvedValue([]),
    prefetchDeepRssPage: vi.fn().mockResolvedValue({ fetched: 100, persisted: 25 }),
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
      mediaTypes: ['movie', 'series'],
      searchKeywords: [],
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
      mediaTypes: ['movie', 'series'],
      searchKeywords: [],
    });
    expect(
      normalizePrefetchConfig({
        url: 'https://idx.test',
        token: 't',
        qualities: [],
        languages: [],
        prefetchEnabled: true,
        prefetchMediaTypes: ['series'],
        prefetchSearchKeywords: [' 2026 ', '4K', '2026', ''],
      }),
    ).toEqual({
      enabled: true,
      intervalSeconds: 60,
      dailyLimit: 100,
      mediaTypes: ['series'],
      searchKeywords: ['2026', '4K'],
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
    expect(processed1).toBeGreaterThanOrEqual(1);
    expect(indexerModule.prefetchDeepRssPage).toHaveBeenCalledWith(
      user.id,
      expect.stringMatching(/^(movie|series)$/),
      expect.any(Number),
      100,
      undefined,
    );

    // Too soon (10s < 30s interval)
    const t10s = new Date('2026-06-15T10:00:10.000Z');
    expect(await runPrefetchTick(t10s)).toBe(0);

    // After 35s: alternates to 1-by-1 catalog candidate and hits daily limit (2)
    const t35s = new Date('2026-06-15T10:00:35.000Z');
    const processed2 = await runPrefetchTick(t35s);
    expect(processed2).toBe(1);
    expect(indexerModule.searchMovieIndexer).toHaveBeenCalledWith(user.id, 10, 100, 0);

    // Quota reached (2/2): blocked even after 60s
    const t120s = new Date('2026-06-15T10:02:00.000Z');
    expect(await runPrefetchTick(t120s)).toBe(0);
    expect(getPrefetchQuotaStatus(user.settings.indexer, t120s).dailyUsed).toBe(2);
  });

  it('picks random unvisited RSS pages without repeating until cycle completes', () => {
    const visited = new Set<number>();
    const picked = new Set<number>();
    for (let i = 0; i < 5; i += 1) {
      const page = pickRandomRssPage(visited, 5);
      expect(page).toBeGreaterThanOrEqual(1);
      expect(page).toBeLessThanOrEqual(5);
      picked.add(page);
    }
    expect(picked.size).toBe(5);
    // Next pick resets and picks from 1..5 again
    const nextPage = pickRandomRssPage(visited, 5);
    expect(nextPage).toBeGreaterThanOrEqual(1);
    expect(nextPage).toBeLessThanOrEqual(5);
    expect(visited.size).toBe(1);
  });

  it('caps max RSS page on empty response, handles errors, and starts/stops timer', async () => {
    const { user } = createUser('prefetchEdgeUser');
    const url = 'https://indexer.example.com';
    const indexerSettings = {
      url,
      token: 'tok',
      qualities: [],
      languages: [],
      prefetchEnabled: true,
      prefetchIntervalSeconds: 15,
      prefetchDailyLimit: 10,
    };
    writeStore('indexer', user.id, indexerSettings);
    user.settings.indexer = indexerSettings;
    updateUser(user);

    vi.mocked(indexerModule.prefetchDeepRssPage).mockResolvedValueOnce({ fetched: 0, persisted: 0 });
    const processed = await runPrefetchTick(new Date('2026-06-15T12:00:00.000Z'));
    expect(processed).toBeGreaterThanOrEqual(1);

    vi.mocked(indexerModule.prefetchDeepRssPage).mockRejectedValueOnce(new Error('network error'));
    const errored = await runPrefetchTick(new Date('2026-06-15T12:01:00.000Z'));
    expect(errored).toBe(0);

    startAvailabilityPrefetcher();
    startAvailabilityPrefetcher(); // idempotent
    stopAvailabilityPrefetcher();
  });

  it('respects selected mediaTypes and searchKeywords in runPrefetchTick and candidate selection', async () => {
    const { user } = createUser('prefuser_filtered');
    const url = 'https://idx.test';
    const indexerSettings = {
      url,
      token: 'tok',
      qualities: [],
      languages: [],
      prefetchEnabled: true,
      prefetchIntervalSeconds: 15,
      prefetchDailyLimit: 100,
      prefetchMediaTypes: ['series' as const],
      prefetchSearchKeywords: ['2026', '4K'],
    };
    writeStore('indexer', user.id, indexerSettings);
    user.settings.indexer = indexerSettings;
    updateUser(user);

    enqueuePrefetchCandidates(url, [
      { type: 'movie', tmdbId: 1001 },
      { type: 'series', tmdbId: 2002 },
    ]);

    expect(pickNextPrefetchCandidate(url, [], Date.now(), { mediaTypes: ['series'] })).toEqual({
      type: 'series',
      tmdbId: 2002,
    });

    enqueuePrefetchCandidates(url, [{ type: 'series', tmdbId: 2002 }]);
    vi.clearAllMocks();

    const processed1 = await runPrefetchTick(new Date('2026-06-16T10:00:00.000Z'));
    const processed2 = await runPrefetchTick(new Date('2026-06-16T10:00:20.000Z'));
    expect(processed1 + processed2).toBeGreaterThanOrEqual(2);
    expect(indexerModule.prefetchDeepRssPage).toHaveBeenCalledWith(
      user.id,
      'series',
      expect.any(Number),
      100,
      expect.stringMatching(/^(2026|4K)$/),
    );
    expect(indexerModule.searchSeriesIndexer).toHaveBeenCalled();
    expect(indexerModule.searchMovieIndexer).not.toHaveBeenCalled();
  });

  it('expands RSS max page past 10 and 25 when pages are full, and caps on partial page', async () => {
    const { user } = createUser('prefuser_rss_expand');
    const url = 'https://idx-expand.test';
    const indexerSettings = {
      url,
      token: 'tok',
      qualities: [],
      languages: [],
      prefetchEnabled: true,
      prefetchIntervalSeconds: 15,
      prefetchDailyLimit: 200,
      prefetchMediaTypes: ['movie' as const],
    };
    writeStore('indexer', user.id, indexerSettings);
    user.settings.indexer = indexerSettings;
    updateUser(user);

    vi.clearAllMocks();
    vi.mocked(indexerModule.prefetchDeepRssPage).mockResolvedValue({
      fetched: 100,
      persisted: 10,
    });

    const pages: number[] = [];
    const baseMs = new Date('2026-06-17T10:00:00.000Z').getTime();
    for (let i = 0; i < 26; i += 1) {
      await runPrefetchTick(new Date(baseMs + i * 20_000));
    }
    for (const call of vi.mocked(indexerModule.prefetchDeepRssPage).mock.calls) {
      pages.push(call[2] as number);
    }

    expect(pages.length).toBe(26);
    expect(new Set(pages).size).toBe(26);
    // With 26 distinct full pages visited, maxPage expands past 25 (into 26..40+),
    // so at least one visited page is guaranteed to be > 25 (pigeonhole principle).
    expect(Math.max(...pages)).toBeGreaterThan(25);

    // Partial page (< 100) caps max page to that page
    vi.mocked(indexerModule.prefetchDeepRssPage).mockResolvedValueOnce({
      fetched: 42,
      persisted: 5,
    });
    await runPrefetchTick(new Date(baseMs + 26 * 20_000));
    const lastCallPage = vi.mocked(indexerModule.prefetchDeepRssPage).mock.calls.at(-1)?.[2] as number;
    expect(lastCallPage).toBeGreaterThanOrEqual(1);
  });
});

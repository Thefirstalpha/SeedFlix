import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initDB, resetDatabase } from '../../../server/modules/db';
import { createUser } from '../../../server/modules/user';
import * as tmdbModule from '../../../server/modules/tmdb';
import { cacheStore } from '../../../server/cache';
import { traktProvider } from '../../../server/modules/trackers/trakt';
import { simklProvider } from '../../../server/modules/trackers/simkl';
import { betaseriesProvider } from '../../../server/modules/trackers/betaseries';
import { refractProvider } from '../../../server/modules/trackers/refract';
import { asString } from '../../../server/modules/trackers/types';
import {
  getCachedWatched,
  saveCachedWatched,
  saveTrackerAccount,
} from '../../../server/modules/trackers/store';
import {
  connectWithPersonalToken,
  getProviderWatchlist,
  importProviderWatchlist,
  markMediaWatched,
  saveProviderCredentials,
} from '../../../server/modules/trackers';

vi.mock('../../../server/modules/tmdb', async (importOriginal) => {
  const actual = await importOriginal<typeof tmdbModule>();
  return {
    ...actual,
    proxyTmdb: vi.fn(),
  };
});

describe('trackers module', () => {
  const mockedProxyTmdb = vi.mocked(tmdbModule.proxyTmdb);

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    cacheStore.clear();
    vi.restoreAllMocks();
  });

  it('asString handles strings, numbers, booleans, and nullish values', () => {
    expect(asString('abc')).toBe('abc');
    expect(asString(42)).toBe('42');
    expect(asString(true)).toBe('true');
    expect(asString(null, 'fallback')).toBe('fallback');
    expect(asString({}, 'fallback')).toBe('fallback');
  });

  describe('traktProvider', () => {
    const creds = { clientId: 'cid', clientSecret: 'csec' };

    it('handles device poll statuses and refreshAccessToken', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('{}', { status: 400 }))
        .mockResolvedValueOnce(new Response('{}', { status: 404 }))
        .mockResolvedValueOnce(new Response('{}', { status: 410 }))
        .mockResolvedValueOnce(new Response('{}', { status: 418 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ access_token: 'new-tok', refresh_token: 'new-ref', expires_in: 3600 }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response('{}', { status: 401 }));

      expect((await traktProvider.pollDeviceToken(creds, 'd')).status).toBe('slow_down');
      expect((await traktProvider.pollDeviceToken(creds, 'd')).status).toBe('pending');
      expect((await traktProvider.pollDeviceToken(creds, 'd')).status).toBe('expired');
      expect((await traktProvider.pollDeviceToken(creds, 'd')).status).toBe('denied');

      const refreshed = await traktProvider.refreshAccessToken!(creds, 'old-ref');
      expect(refreshed).toMatchObject({
        status: 'authorized',
        accessToken: 'new-tok',
        refreshToken: 'new-ref',
      });
      expect(await traktProvider.refreshAccessToken!(creds, 'old-ref')).toBeNull();
    });

    it('fetches watchlist, watched, and marks watched for movie and series', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify([{ movie: { title: 'M1', year: 2020, ids: { tmdb: 101 } } }]),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify([{ show: { title: 'S1', year: 2021, ids: { tmdb: 202 } } }]),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ movie: { ids: { tmdb: 101 } } }]), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ show: { ids: { tmdb: 202 } } }]), { status: 200 }),
        )
        .mockResolvedValueOnce(new Response('{}', { status: 201 }))
        .mockResolvedValueOnce(new Response('{}', { status: 201 }))
        .mockResolvedValueOnce(new Response('{}', { status: 500 }));

      const wl = await traktProvider.fetchWatchlist(creds, 'tok');
      expect(wl).toHaveLength(2);

      const watched = await traktProvider.fetchWatched(creds, 'tok');
      expect(watched).toEqual({ movies: [101], series: [202] });

      await traktProvider.markWatched(creds, 'tok', 101, 'movie');
      await traktProvider.markWatched(creds, 'tok', 202, 'series');
      await expect(traktProvider.markWatched(creds, 'tok', 101, 'movie')).rejects.toThrow();
    });
  });

  describe('simklProvider', () => {
    const creds = { clientId: 'simkl-id' };

    it('handles startDeviceAuth, pollDeviceToken, fetchWatchlist, and markWatched', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              user_code: 'PIN99',
              verification_url: 'https://simkl.com/pin',
              expires_in: 900,
              interval: 5,
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'Authorization pending' }), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ movies: [{ movie: { title: 'Inception', ids: { tmdb: 27205 } } }] }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ shows: [{ show: { title: 'Dark', ids: { tmdb: 70523 } } }] }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ anime: [{ show: { title: 'Attack', ids: { tmdb: 1429 } } }] }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response('{}', { status: 200 }))
        .mockResolvedValueOnce(new Response('{}', { status: 500 }));

      const auth = await simklProvider.startDeviceAuth(creds);
      expect(auth.userCode).toBe('PIN99');

      expect((await simklProvider.pollDeviceToken(creds, 'PIN99')).status).toBe('pending');

      const wl = await simklProvider.fetchWatchlist(creds, 'tok');
      expect(wl.map((i) => i.tmdbId)).toEqual([27205, 70523, 1429]);

      await simklProvider.markWatched(creds, 'tok', 27205, 'movie');
      await expect(simklProvider.markWatched(creds, 'tok', 70523, 'series')).rejects.toThrow();
    });
  });

  describe('betaseriesProvider', () => {
    const creds = { clientId: 'bs-id', clientSecret: 'bs-sec' };

    it('handles startDeviceAuth, poll errors, watchlist, watched, and markWatched', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              device_code: 'dc',
              user_code: '123-456',
              verification_url: 'https://www.betaseries.com/device',
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ errors: [{ code: 4003 }] }), { status: 400 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ errors: [{ code: 4004 }] }), { status: 400 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ errors: [{ code: 4001 }] }), { status: 400 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              movies: [
                { id: 1, title: 'ToWatch', themoviedb_id: 550, user: { status: 0 } },
                { id: 2, title: 'Watched', themoviedb_id: 603, user: { status: 1 } },
              ],
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              shows: [
                { id: 3, title: 'ActiveShow', themoviedb_id: 1396, user: { archived: false } },
                { id: 4, title: 'ArchivedShow', themoviedb_id: 999, user: { archived: true } },
              ],
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ movie: { id: 1 } }), { status: 200 }))
        .mockResolvedValueOnce(new Response('{}', { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ show: { id: 3 } }), { status: 200 }))
        .mockResolvedValueOnce(new Response('{}', { status: 200 }));

      const auth = await betaseriesProvider.startDeviceAuth(creds);
      expect(auth.userCode).toBe('123-456');

      expect((await betaseriesProvider.pollDeviceToken(creds, 'dc')).status).toBe('expired');
      expect((await betaseriesProvider.pollDeviceToken(creds, 'dc')).status).toBe('denied');
      expect((await betaseriesProvider.pollDeviceToken(creds, 'dc')).status).toBe('pending');

      const wl = await betaseriesProvider.fetchWatchlist(creds, 'tok');
      expect(wl.map((i) => i.tmdbId)).toEqual([550, 1396]);

      await betaseriesProvider.markWatched(creds, 'tok', 550, 'movie');
      await betaseriesProvider.markWatched(creds, 'tok', 1396, 'series');
    });
  });

  describe('refractProvider', () => {
    const creds = { clientId: 'rf-cid' };

    it('handles device auth, poll statuses, refresh token, pagination, and markWatched', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              device_code: 'r-dc',
              user_code: 'R-1234',
              verification_uri: 'https://getrefract.app/device',
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'slow_down' }), { status: 400 }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'expired_token' }), { status: 400 }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'access_denied' }), { status: 400 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ access_token: 'rf-acc', refresh_token: 'rf-ref', expires_in: 3600 }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ access_token: 'rf-acc-2', refresh_token: 'rf-ref-2', expires_in: 3600 }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: [{ type: 'movie', title: 'P1', ids: { tmdb: 10 } }],
              has_more: true,
              next_cursor: 'c2',
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: [{ type: 'show', title: 'P2', ids: { tmdb: 20 } }],
              has_more: false,
              next_cursor: null,
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ data: [{ ids: { refract: 'rf-m1' } }] }), { status: 200 }),
        )
        .mockResolvedValueOnce(new Response('{}', { status: 201 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ data: [{ ids: { refract: 'rf-s1' } }] }), { status: 200 }),
        )
        .mockResolvedValueOnce(new Response('{}', { status: 200 }));

      const auth = await refractProvider.startDeviceAuth(creds);
      expect(auth.userCode).toBe('R-1234');

      expect((await refractProvider.pollDeviceToken(creds, 'r-dc')).status).toBe('slow_down');
      expect((await refractProvider.pollDeviceToken(creds, 'r-dc')).status).toBe('expired');
      expect((await refractProvider.pollDeviceToken(creds, 'r-dc')).status).toBe('denied');
      expect((await refractProvider.pollDeviceToken(creds, 'r-dc')).status).toBe('authorized');

      const refreshed = await refractProvider.refreshAccessToken!(creds, 'rf-ref');
      expect(refreshed?.accessToken).toBe('rf-acc-2');

      const wl = await refractProvider.fetchWatchlist(creds, 'rf-acc-2');
      expect(wl.map((i) => i.tmdbId)).toEqual([10, 20]);

      await refractProvider.markWatched(creds, 'rf-acc-2', 10, 'movie');
      await refractProvider.markWatched(creds, 'rf-acc-2', 20, 'series');
    });
  });

  describe('tracker orchestration & store', () => {
    it('imports watchlist items, caches watchlist, refreshes expired tokens, and marks watched', async () => {
      const { user } = createUser('orchUser');
      saveProviderCredentials(user.id, 'trakt', 'cid', 'csec');
      saveTrackerAccount(user.id, 'trakt', {
        accessToken: 'expired-tok',
        refreshToken: 'ref-tok',
        expiresAt: Date.now() - 10_000,
      });

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/oauth/token')) {
          return new Response(
            JSON.stringify({ access_token: 'fresh-tok', refresh_token: 'ref-2', expires_in: 3600 }),
            { status: 200 },
          );
        }
        if (url.includes('/sync/watchlist/movies')) {
          return new Response(
            JSON.stringify([{ movie: { title: 'Fight Club', year: 1999, ids: { tmdb: 550 } } }]),
            { status: 200 },
          );
        }
        if (url.includes('/sync/watchlist/shows')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('/sync/history')) {
          return new Response('{}', { status: 201 });
        }
        return new Response('{}', { status: 404 });
      });

      mockedProxyTmdb.mockResolvedValue({
        id: 550,
        title: 'Fight Club',
        original_title: 'Fight Club',
        release_date: '1999-10-15',
        vote_average: 8.4,
        genres: [{ id: 18, name: 'Drame' }],
        poster_path: '/poster.jpg',
        overview: 'Overview',
        original_language: 'en',
      });

      const firstFetch = await getProviderWatchlist(user.id, 'trakt', 'fr', false);
      expect(firstFetch).toHaveLength(1);
      const cachedFetch = await getProviderWatchlist(user.id, 'trakt', 'fr', false);
      expect(cachedFetch).toHaveLength(1);

      const importRes1 = await importProviderWatchlist(user.id, 'trakt', { autoGrab: true });
      expect(importRes1).toEqual({ imported: 1, skipped: 0, failed: 0 });

      const importRes2 = await importProviderWatchlist(user.id, 'trakt', { autoGrab: false });
      expect(importRes2).toEqual({ imported: 0, skipped: 1, failed: 0 });

      saveCachedWatched(user.id, { movies: [], series: [] });
      await markMediaWatched(user.id, 'trakt', 550, 'movie');
      expect(getCachedWatched(user.id).movies).toContain(550);
    });

    it('rejects empty personal token', async () => {
      const { user } = createUser('tokErrUser');
      await expect(connectWithPersonalToken(user.id, 'refract', '   ')).rejects.toThrow();
    });
  });
});

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { initDB, resetDatabase } from '../../../server/modules/db';
import { createUser } from '../../../server/modules/user';
import * as tmdbModule from '../../../server/modules/tmdb';
import { router as trackersRouter } from '../../../server/routes/trackers';
import { cacheStore } from '../../../server/cache';
import { createSessionCookie, createTestApp } from './testApp';

vi.mock('../../../server/modules/tmdb', async (importOriginal) => {
  const actual = await importOriginal<typeof tmdbModule>();
  return {
    ...actual,
    proxyTmdb: vi.fn(),
  };
});

describe('Route: /api/trackers', () => {
  const app = createTestApp(trackersRouter);
  const mockedProxyTmdb = vi.mocked(tmdbModule.proxyTmdb);

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    cacheStore.clear();
    vi.restoreAllMocks();
  });

  it('should return initial disconnected statuses for trakt, simkl, betaseries, refract', async () => {
    const { user } = createUser('trackerUser');
    const cookie = createSessionCookie(user.id);

    const res = await request(app).get('/api/trackers/status').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.trackers).toHaveLength(4);
    expect(res.body.trackers.map((t: { provider: string }) => t.provider)).toEqual([
      'trakt',
      'simkl',
      'betaseries',
      'refract',
    ]);
    expect(res.body.trackers.every((t: { connected: boolean }) => !t.connected)).toBe(true);
  });

  it('should save credentials, run device auth + poll, and fetch Trakt watchlist', async () => {
    const { user } = createUser('traktUser');
    const cookie = createSessionCookie(user.id);

    const credRes = await request(app)
      .post('/api/trackers/trakt/credentials')
      .set('Cookie', cookie)
      .send({ clientId: 'trakt-id', clientSecret: 'trakt-secret' });
    expect(credRes.status).toBe(200);

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/oauth/device/code')) {
        return new Response(
          JSON.stringify({
            device_code: 'dev-123',
            user_code: 'ABCD-1234',
            verification_url: 'https://trakt.tv/activate',
            expires_in: 600,
            interval: 5,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/oauth/device/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'trakt-access-token',
            refresh_token: 'trakt-refresh-token',
            expires_in: 7776000,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/users/me')) {
        return new Response(JSON.stringify({ username: 'alice' }), { status: 200 });
      }
      if (url.includes('/sync/watchlist/movies')) {
        return new Response(
          JSON.stringify([
            {
              listed_at: '2026-01-01T00:00:00Z',
              movie: { title: 'Fight Club', year: 1999, ids: { tmdb: 550 } },
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/sync/watchlist/shows')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const authRes = await request(app)
      .post('/api/trackers/trakt/auth/device')
      .set('Cookie', cookie);
    expect(authRes.status).toBe(200);
    expect(authRes.body.userCode).toBe('ABCD-1234');

    const pollRes = await request(app)
      .post('/api/trackers/trakt/auth/poll')
      .set('Cookie', cookie)
      .send({ deviceCode: 'dev-123' });
    expect(pollRes.status).toBe(200);
    expect(pollRes.body).toEqual({ status: 'authorized', username: 'alice' });

    mockedProxyTmdb.mockResolvedValueOnce({
      id: 550,
      title: 'Fight Club',
      release_date: '1999-10-15',
      vote_average: 8.4,
      genres: [{ id: 18, name: 'Drame' }],
      poster_path: '/poster.jpg',
      overview: 'An insomniac office worker...',
      original_language: 'en',
    });

    const wlRes = await request(app)
      .get('/api/trackers/trakt/watchlist')
      .set('Cookie', cookie);
    expect(wlRes.status).toBe(200);
    expect(wlRes.body.items).toHaveLength(1);
    expect(wlRes.body.items[0]).toMatchObject({
      tmdbId: 550,
      type: 'movie',
      title: 'Fight Club',
      year: 1999,
      genre: 'Drame',
      provider: 'trakt',
    });

    const delRes = await request(app).delete('/api/trackers/trakt').set('Cookie', cookie);
    expect(delRes.status).toBe(200);

    const statusRes = await request(app).get('/api/trackers/status').set('Cookie', cookie);
    const traktStatus = statusRes.body.trackers.find(
      (t: { provider: string }) => t.provider === 'trakt',
    );
    expect(traktStatus.connected).toBe(false);
    expect(traktStatus.configured).toBe(true);

    fetchMock.mockRestore();
  });

  it('should handle Simkl and BetaSeries watchlists and watched sync', async () => {
    const { user } = createUser('multiTrackerUser');
    const cookie = createSessionCookie(user.id);

    await request(app)
      .post('/api/trackers/simkl/credentials')
      .set('Cookie', cookie)
      .send({ clientId: 'simkl-id' });
    await request(app)
      .post('/api/trackers/betaseries/credentials')
      .set('Cookie', cookie)
      .send({ clientId: 'bs-id', clientSecret: 'bs-secret' });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('api.simkl.com/oauth/pin/SIMKL1')) {
        return new Response(JSON.stringify({ result: 'OK', access_token: 'simkl-tok' }), {
          status: 200,
        });
      }
      if (url.includes('api.simkl.com/users/settings')) {
        return new Response(JSON.stringify({ user: { name: 'bob' } }), { status: 200 });
      }
      if (url.includes('api.simkl.com/sync/all-items/movies/completed')) {
        return new Response(JSON.stringify({ movies: [{ movie: { ids: { tmdb: 603 } } }] }), {
          status: 200,
        });
      }
      if (url.includes('api.simkl.com/sync/all-items/')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.includes('api.betaseries.com/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'bs-tok' }), { status: 200 });
      }
      if (url.includes('api.betaseries.com/members/infos')) {
        return new Response(JSON.stringify({ member: { login: 'charlie' } }), { status: 200 });
      }
      if (url.includes('api.betaseries.com/movies/member')) {
        return new Response(JSON.stringify({ movies: [] }), { status: 200 });
      }
      if (url.includes('api.betaseries.com/shows/member')) {
        return new Response(
          JSON.stringify({
            shows: [
              { id: 1, title: 'Breaking Bad', themoviedb_id: 1396, user: { remaining: 0 } },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const simklPoll = await request(app)
      .post('/api/trackers/simkl/auth/poll')
      .set('Cookie', cookie)
      .send({ deviceCode: 'SIMKL1' });
    expect(simklPoll.body).toEqual({ status: 'authorized', username: 'bob' });

    const bsPoll = await request(app)
      .post('/api/trackers/betaseries/auth/poll')
      .set('Cookie', cookie)
      .send({ deviceCode: 'BS1' });
    expect(bsPoll.body).toEqual({ status: 'authorized', username: 'charlie' });

    const watchedRes = await request(app)
      .get('/api/trackers/watched?refresh=true')
      .set('Cookie', cookie);
    expect(watchedRes.status).toBe(200);
    expect(watchedRes.body.movies).toContain(603);
    expect(watchedRes.body.series).toContain(1396);

    fetchMock.mockRestore();
  });

  it('should connect Refract with personal key, fetch watchlist and watched library', async () => {
    const { user } = createUser('refractUser');
    const cookie = createSessionCookie(user.id);

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('getrefract.app/v1/me')) {
        return new Response(JSON.stringify({ username: 'florent' }), { status: 200 });
      }
      if (url.includes('getrefract.app/v1/watchlist')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                type: 'show',
                title: 'Severance',
                year: 2022,
                ids: { refract: 'rf-1', tmdb: 95396 },
              },
            ],
            has_more: false,
            next_cursor: null,
          }),
          { status: 200 },
        );
      }
      if (url.includes('getrefract.app/v1/library?status=completed')) {
        return new Response(
          JSON.stringify({
            data: [{ type: 'movie', ids: { refract: 'rf-2', tmdb: 27205 } }],
            has_more: false,
            next_cursor: null,
          }),
          { status: 200 },
        );
      }
      if (url.includes('getrefract.app/v1/library?status=up_to_date')) {
        return new Response(JSON.stringify({ data: [], has_more: false, next_cursor: null }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 404 });
    });

    const tokenRes = await request(app)
      .post('/api/trackers/refract/token')
      .set('Cookie', cookie)
      .send({ token: 'rfk_test_personal_key' });
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.body).toEqual({ ok: true, username: 'florent' });

    mockedProxyTmdb.mockResolvedValue({
      id: 95396,
      name: 'Severance',
      original_name: 'Severance',
      first_air_date: '2022-02-18',
      vote_average: 8.4,
      genres: [{ id: 18, name: 'Drame' }],
      poster_path: '/sev.jpg',
      overview: 'Mark leads a team...',
      original_language: 'en',
    });

    const wlRes = await request(app)
      .get('/api/trackers/refract/watchlist')
      .set('Cookie', cookie);
    expect(wlRes.status).toBe(200);
    expect(wlRes.body.items).toHaveLength(1);
    expect(wlRes.body.items[0]).toMatchObject({
      tmdbId: 95396,
      type: 'series',
      title: 'Severance',
      provider: 'refract',
    });

    const watchedRes = await request(app)
      .get('/api/trackers/watched?refresh=true')
      .set('Cookie', cookie);
    expect(watchedRes.status).toBe(200);
    expect(watchedRes.body.movies).toContain(27205);

    const importRes = await request(app)
      .post('/api/trackers/refract/import')
      .set('Cookie', cookie)
      .send({ autoGrab: false });
    expect(importRes.status).toBe(200);
    expect(importRes.body).toEqual({ ok: true, imported: 1, skipped: 0, failed: 0 });

    const invalidPoll = await request(app)
      .post('/api/trackers/refract/auth/poll')
      .set('Cookie', cookie)
      .send({});
    expect(invalidPoll.status).toBe(400);

    const invalidWatched = await request(app)
      .post('/api/trackers/refract/watched')
      .set('Cookie', cookie)
      .send({ tmdbId: 'abc', type: 'movie' });
    expect(invalidWatched.status).toBe(400);

    fetchMock.mockRestore();
  });
});

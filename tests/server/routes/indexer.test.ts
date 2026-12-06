import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { initDB, resetDatabase } from '../../../server/modules/db';
import { recordAvailabilityFromResults } from '../../../server/modules/availabilityCache';
import * as indexerModule from '../../../server/modules/indexer';
import { router as indexerRouter } from '../../../server/routes/indexer';
import { createUser } from '../../../server/modules/user';
import { createSessionCookie, createTestApp } from './testApp';

vi.mock('../../../server/modules/indexer', async (importOriginal) => {
  const actual = await importOriginal<typeof indexerModule>();
  return {
    ...actual,
    configureIndexer: vi.fn(),
    getIndexerSettings: vi.fn(),
    searchMovieIndexer: vi.fn(),
    searchSeriesIndexer: vi.fn(),
    getMoviesIndexerResult: vi.fn(),
    getSeriesIndexerResult: vi.fn(),
    rejectIndexerResultByGuid: vi.fn(),
    rejectAllIndexerResultsByGuids: vi.fn(),
    fetchTmdbMetadataForAvailability: vi.fn().mockResolvedValue({ status: 'error' }),
  };
});

describe('Route: /api/indexer', () => {
  const app = createTestApp(indexerRouter);
  const mockedGetSettings = vi.mocked(indexerModule.getIndexerSettings);
  const mockedConfigure = vi.mocked(indexerModule.configureIndexer);
  const mockedSearchMovie = vi.mocked(indexerModule.searchMovieIndexer);
  const mockedSearchSeries = vi.mocked(indexerModule.searchSeriesIndexer);
  const mockedGetMoviesResult = vi.mocked(indexerModule.getMoviesIndexerResult);
  const mockedGetSeriesResult = vi.mocked(indexerModule.getSeriesIndexerResult);
  const mockedReject = vi.mocked(indexerModule.rejectIndexerResultByGuid);
  const mockedRejectAll = vi.mocked(indexerModule.rejectAllIndexerResultsByGuids);

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    vi.restoreAllMocks();
  });

  it('should get indexer configuration without token', async () => {
    const { user } = createUser('indexerUser1');
    const cookie = createSessionCookie(user.id);
    mockedGetSettings.mockReturnValueOnce({
      url: 'https://indexer.example.com',
      token: 'secret-token',
      qualities: ['1080p'],
      languages: ['MULTI'],
    } as any);

    const res = await request(app).get('/api/indexer/configure').set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://indexer.example.com');
    expect(res.body.token).toBeUndefined();
    expect(res.body.hasToken).toBe(true);
  });

  it('should preserve existing token when not provided in POST /api/indexer/configure', async () => {
    const { user } = createUser('indexerUserPreserve');
    const cookie = createSessionCookie(user.id);
    mockedGetSettings.mockReturnValueOnce({
      url: 'https://indexer.example.com',
      token: 'existing-secret-token',
      qualities: ['1080p'],
      languages: ['MULTI'],
    } as any);
    mockedConfigure.mockResolvedValueOnce(undefined);

    const res = await request(app)
      .post('/api/indexer/configure')
      .set('Cookie', cookie)
      .send({
        url: 'https://indexer.example.com',
        token: '',
        qualities: ['2160p'],
        languages: ['VFF'],
      });

    expect(res.status).toBe(200);
    expect(mockedConfigure).toHaveBeenCalledWith(
      user.id,
      expect.objectContaining({
        token: 'existing-secret-token',
        qualities: ['2160p'],
        languages: ['VFF'],
      }),
    );
  });

  it('should configure indexer via POST /api/indexer/configure', async () => {
    const { user } = createUser('indexerUser2');
    const cookie = createSessionCookie(user.id);
    mockedConfigure.mockResolvedValueOnce(undefined);

    const res = await request(app)
      .post('/api/indexer/configure')
      .set('Cookie', cookie)
      .send({
        url: 'https://indexer.example.com',
        token: 'new-token',
        qualities: ['1080p'],
        languages: ['MULTI'],
      });

    expect(res.status).toBe(200);
    expect(res.body.message).toContain('configured successfully');
  });

  it('should search movie releases via GET /api/indexer/search/movies/:id', async () => {
    const { user } = createUser('indexerUser3');
    const cookie = createSessionCookie(user.id);
    mockedSearchMovie.mockResolvedValueOnce([{ title: 'Movie Release 1080p' } as any]);

    const res = await request(app)
      .get('/api/indexer/search/movies/550')
      .set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.items).toHaveLength(1);
  });

  it('should search series releases via GET /api/indexer/search/series/:id', async () => {
    const { user } = createUser('indexerUser4');
    const cookie = createSessionCookie(user.id);
    mockedSearchSeries.mockResolvedValueOnce([{ title: 'Series S01E01 1080p' } as any]);

    const res = await request(app)
      .get('/api/indexer/search/series/1399?season=1')
      .set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.items).toHaveLength(1);
  });

  it('should get cached results for movies and series', async () => {
    const { user } = createUser('indexerUser5');
    const cookie = createSessionCookie(user.id);
    mockedGetMoviesResult.mockResolvedValueOnce([{ title: 'Cached Movie' } as any]);
    mockedGetSeriesResult.mockResolvedValueOnce([{ title: 'Cached Series' } as any]);

    const resMovies = await request(app).get('/api/indexer/results/movies').set('Cookie', cookie);
    expect(resMovies.status).toBe(200);
    expect(resMovies.body.items).toHaveLength(1);

    const resSeries = await request(app).get('/api/indexer/results/series').set('Cookie', cookie);
    expect(resSeries.status).toBe(200);
    expect(resSeries.body.items).toHaveLength(1);
  });

  it('should reject indexer result via POST /api/indexer/results/reject', async () => {
    const { user } = createUser('indexerUser6');
    const cookie = createSessionCookie(user.id);
    mockedReject.mockResolvedValueOnce(undefined);

    const res = await request(app)
      .post('/api/indexer/results/reject')
      .set('Cookie', cookie)
      .send({ guid: 'guid-123' });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('should batch reject indexer results via POST /api/indexer/results/reject-all', async () => {
    const { user } = createUser('indexerUser7');
    const cookie = createSessionCookie(user.id);
    mockedRejectAll.mockResolvedValueOnce(undefined);

    const res = await request(app)
      .post('/api/indexer/results/reject-all')
      .set('Cookie', cookie)
      .send({ guids: ['g1', 'g2'] });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('should return availability batch via POST /api/indexer/availability/batch', async () => {
    const { user } = createUser('indexerUserBatch');
    const cookie = createSessionCookie(user.id);
    const url = 'https://indexer.example.com/torznab';
    mockedGetSettings.mockReturnValue({
      url,
      token: 'tok',
      qualities: ['1080p'],
      languages: ['MULTI'],
      autoDownload: false,
    });

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 550,
      results: [
        {
          title: 'Fight.Club.1999.1080p.MULTI',
          link: 'https://indexer.example.com/1',
          guid: 'fc-1',
          quality: '1080p',
          language: 'MULTI',
          seeders: 12,
        },
      ],
      source: 'manual_search',
    });

    const res = await request(app)
      .post('/api/indexer/availability/batch')
      .set('Cookie', cookie)
      .send({
        items: [
          { type: 'movie', tmdbId: 550 },
          { type: 'series', tmdbId: 999999 },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.items['movie:550']?.status).toBe('available');
    expect(res.body.items['movie:550']?.matchesUserFilters).toBe(true);
    expect(res.body.items['series:999999']).toBeUndefined();
  });

  it('should return single availability entry or 400 on invalid params via GET /api/indexer/availability/:type/:id', async () => {
    const { user } = createUser('indexerUserSingle');
    const cookie = createSessionCookie(user.id);
    const url = 'https://indexer.example.com/torznab';
    mockedGetSettings.mockReturnValue({
      url,
      token: 'tok',
      qualities: [],
      languages: [],
      autoDownload: false,
    });

    const invalidType = await request(app)
      .get('/api/indexer/availability/anime/123')
      .set('Cookie', cookie);
    expect(invalidType.status).toBe(400);

    const notFound = await request(app)
      .get('/api/indexer/availability/movie/12345')
      .set('Cookie', cookie);
    expect(notFound.status).toBe(200);
    expect(notFound.body.item).toBeNull();
  });

  it('should return paginated available catalog via GET /api/indexer/availability/catalog', async () => {
    const { user } = createUser('indexerUserCatalog');
    const cookie = createSessionCookie(user.id);
    const url = 'https://indexer.example.com/torznab';
    mockedGetSettings.mockReturnValue({
      url,
      token: 'tok',
      qualities: ['1080p'],
      languages: ['MULTI'],
      autoDownload: false,
    });

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 27205,
      results: [
        {
          title: 'Inception.2010.1080p.MULTI',
          link: 'https://indexer.example.com/1',
          guid: 'inc-1',
          quality: '1080p',
          language: 'MULTI',
          seeders: 15,
        },
      ],
      source: 'manual_search',
      tmdbMeta: {
        title: 'Inception',
        posterPath: '/inc.jpg',
        releaseYear: 2010,
        voteAverage: 8.4,
        genres: ['Sci-Fi'],
      },
    });

    const res = await request(app)
      .get('/api/indexer/availability/catalog?type=movie&q=inception')
      .set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].tmdbId).toBe(27205);
    expect(res.body.items[0].title).toBe('Inception');
  });

  it('should return stats and clear availability cache via stats/cache endpoints', async () => {
    const { user } = createUser('indexerUserStats');
    const cookie = createSessionCookie(user.id);
    const url = 'https://indexer.example.com/torznab';
    mockedGetSettings.mockReturnValue({
      url,
      token: 'tok',
      qualities: [],
      languages: [],
      autoDownload: false,
      prefetchEnabled: true,
      prefetchIntervalSeconds: 45,
      prefetchDailyLimit: 50,
    });

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'movie',
      tmdbId: 550,
      results: [],
      source: 'manual_search',
    });

    const statsRes = await request(app)
      .get('/api/indexer/availability/stats')
      .set('Cookie', cookie);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.ok).toBe(true);
    expect(statsRes.body.stats.total).toBe(1);
    expect(statsRes.body.stats.unavailable).toBe(1);
    expect(statsRes.body.prefetch.enabled).toBe(true);
    expect(statsRes.body.prefetch.dailyLimit).toBe(50);

    const delRes = await request(app)
      .delete('/api/indexer/availability/cache')
      .set('Cookie', cookie);
    expect(delRes.status).toBe(200);
    expect(delRes.body.ok).toBe(true);
    expect(delRes.body.deleted).toBe(1);
  });

  it('should backfill missing metadata and purge not_found entries in /availability/catalog', async () => {
    const { user } = createUser('indexerUserBackfill');
    const cookie = createSessionCookie(user.id);
    const url = 'https://indexer.example.com/torznab';
    mockedGetSettings.mockReturnValue({
      url,
      token: 'tok',
      qualities: [],
      languages: [],
      autoDownload: false,
    });

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'series',
      tmdbId: 53179,
      results: [
        {
          title: 'Valid.Show.S01',
          link: 'https://idx/1',
          guid: 'g-53179',
          quality: '1080p',
          seeders: 5,
        },
      ],
      source: 'rss',
    });

    recordAvailabilityFromResults({
      indexerUrl: url,
      mediaType: 'series',
      tmdbId: 999888,
      results: [
        {
          title: 'Invalid.Id.Show.S01',
          link: 'https://idx/2',
          guid: 'g-999888',
          quality: '1080p',
          seeders: 5,
        },
      ],
      source: 'rss',
    });

    const mockedFetchMeta = vi.mocked(indexerModule.fetchTmdbMetadataForAvailability);
    mockedFetchMeta.mockImplementation(async (_type, id) => {
      if (id === 53179) {
        return {
          status: 'ok',
          meta: {
            title: 'Real Series Title',
            posterPath: '/real.jpg',
            releaseYear: 2021,
            voteAverage: 8.2,
            genres: ['Drama'],
          },
        };
      }
      return { status: 'not_found' };
    });

    const res = await request(app)
      .get('/api/indexer/availability/catalog?type=series')
      .set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].title).toBe('Real Series Title');
    expect(res.body.items[0].posterPath).toBe('/real.jpg');

    const singleRes = await request(app)
      .get('/api/indexer/availability/series/53179')
      .set('Cookie', cookie);
    expect(singleRes.status).toBe(200);
    expect(singleRes.body.item?.tmdbId).toBe(53179);

    const invalidIdRes = await request(app)
      .get('/api/indexer/availability/series/abc')
      .set('Cookie', cookie);
    expect(invalidIdRes.status).toBe(400);
  });
});


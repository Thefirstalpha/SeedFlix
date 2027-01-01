import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, initDB, readStore, resetDatabase, writeStore } from '../../../server/modules/db';
import {
  configureIndexer,
  extractEpisodeNumber,
  extractLanguage,
  extractQuality,
  extractSeasonNumber,
  extractSource,
  extractWishlistItemsFromIndexerResults,
  getIndexerSettings,
  getMoviesIndexerResult,
  getSeriesIndexerResult,
  matchesIndexerFilters,
  processWishlistIndexer,
  rejectAllIndexerResultsByGuids,
  rejectIndexerResultByGuid,
  searchMovieIndexer,
  searchSeriesIndexer,
  updateIndexerProcess,
} from '../../../server/modules/indexer';
import * as torznabModule from '../../../server/modules/torznab';
import * as tmdbModule from '../../../server/modules/tmdb';
import { createUser, updateUser } from '../../../server/modules/user';
import { IndexerSettings } from '../../../common/settings';
import { updateGlobalConfig } from '../../../server/modules/setting';
import { getNotifications } from '../../../server/modules/notification';

// Mock torznab and tmdb
vi.mock('../../../server/modules/torznab', async (importOriginal) => {
  const actual = await importOriginal<typeof torznabModule>();
  return {
    ...actual,
    checkTorznabConnection: vi.fn(),
    searchTorznab: vi.fn(),
    rssTorznab: vi.fn(),
  };
});

vi.mock('../../../server/modules/tmdb', async (importOriginal) => {
  const actual = await importOriginal<typeof tmdbModule>();
  return {
    ...actual,
    proxyTmdb: vi.fn(),
  };
});

vi.mock('../../../server/modules/transmission', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../server/modules/transmission')>();
  return {
    ...actual,
    startDownload: vi.fn().mockResolvedValue(undefined),
  };
});

describe('indexer module', () => {
  let userId: number;
  const sampleSettings: IndexerSettings = {
    url: 'https://indexer.example.com',
    token: 'tok-123',
    qualities: ['1080p', '2160p'],
    languages: ['VFF', 'MULTI'],
  };

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    vi.clearAllMocks();
    const { user } = createUser('indexerUser');
    userId = user.id;
  });

  describe('Title Metadata Extraction', () => {
    it('should extract quality from release title', () => {
      expect(extractQuality('Movie.Name.2024.1080p.mkv')).toBe('1080p');
      expect(extractQuality('Movie.Name.2024.2160p.mkv')).toBe('2160p');
      expect(extractQuality('Movie.Name.2024.720p.mkv')).toBe('720p');
      expect(extractQuality('Movie.Name.2024.SD.mkv')).toBe('480p');
      expect(extractQuality('Movie Name 2024 1080p WEB-DL')).toBe('1080p');
      expect(extractQuality('Movie Name (2024) [4K UHD]')).toBe('2160p');
      expect(extractQuality('Movie Name 1080i HDTV')).toBe('1080p');
      expect(extractQuality('Movie_Name_720p_x265')).toBe('720p');
      expect(extractQuality('Movie.Name.576p.DVDRip')).toBe('480p');
      expect(extractQuality('Movie.Name.NoQuality')).toBeNull();
    });

    it('should extract source from release title', () => {
      expect(extractSource('Movie.Name.2024.1080p.web-dl.x264')).toBe('WEB');
      expect(extractSource('Movie.Name.2024.1080p.bluray.x264')).toBe('BluRay');
      expect(extractSource('Movie.Name.2024.1080p.webrip.x264')).toBe('WEBRip');
      expect(extractSource('Movie.Name.2024.hdtv.x264')).toBe('HDTV');
      expect(extractSource('Movie Name 2024 REMUX 1080p')).toBe('BluRay');
      expect(extractSource('Movie Name 2024 BDRip x264')).toBe('BDRip');
      expect(extractSource('Movie.NoSource')).toBeNull();
    });

    it('should extract language from release title', () => {
      expect(extractLanguage('Movie.Name.2024.multi.1080p')).toBe('MULTI');
      expect(extractLanguage('Movie.Name.2024.vff.1080p')).toBe('VFF');
      expect(extractLanguage('Movie.Name.2024.truefrench.1080p')).toBe('VFF');
      expect(extractLanguage('Movie.Name.2024.vostfr.1080p')).toBe('VOSTFR');
      expect(extractLanguage('Movie Name 2024 TRUEFRENCH 1080p')).toBe('VFF');
      expect(extractLanguage('Movie Name 2024 VFQ 1080p')).toBe('VFQ');
      expect(extractLanguage('Movie Name 2024 SUBFRENCH 720p')).toBe('VOSTFR');
      expect(extractLanguage('Movie Name 2024 FRENCH 1080p')).toBe('VF');
      expect(extractLanguage('Movie Name 2024 VO 1080p')).toBe('VO');
      expect(extractLanguage('Movie.NoLanguage')).toBeNull();
    });

    it('should extract season number from release title', () => {
      expect(extractSeasonNumber('Series.Name.S02.1080p')).toBe(2);
      expect(extractSeasonNumber('Series.Name.S01E05.1080p')).toBe(1);
      expect(extractSeasonNumber('Series.Name.S10.MULTI')).toBe(10);
      expect(extractSeasonNumber('Series.Name.Saison.1.FRENCH.1080p')).toBe(1);
      expect(extractSeasonNumber('Series.Name.Season.03.Complete')).toBe(3);
      expect(extractSeasonNumber('Series.Name.2x04.HDTV')).toBe(2);
      expect(extractSeasonNumber('Movie.Name.2024')).toBeNull();
    });

    it('should extract episode number from release title', () => {
      expect(extractEpisodeNumber('Series.Name.S01E08.1080p')).toBe(8);
      expect(extractEpisodeNumber('Series.Name.E12.720p')).toBe(12);
      expect(extractEpisodeNumber('Series.Name.Saison.1.Episode.05.FRENCH')).toBe(5);
      expect(extractEpisodeNumber('Series.Name.Ep.03.720p')).toBe(3);
      expect(extractEpisodeNumber('Series.Name.1x07.HDTV')).toBe(7);
      expect(extractEpisodeNumber('Series.Name.S02.Complete')).toBeNull();
    });
  });

  describe('Configuration & Settings', () => {
    it('should return null when indexer is not configured', () => {
      expect(getIndexerSettings(userId)).toBeNull();
    });

    it('should configure indexer settings on successful connection test', async () => {
      vi.mocked(torznabModule.checkTorznabConnection).mockResolvedValueOnce({} as any);

      await configureIndexer(userId, sampleSettings);

      const saved = getIndexerSettings(userId);
      expect(saved?.url).toBe(sampleSettings.url);
      expect(saved?.token).toBe(sampleSettings.token);
    });

    it('should preserve existing token when updating settings without re-providing token', async () => {
      vi.mocked(torznabModule.checkTorznabConnection).mockResolvedValue({} as any);

      await configureIndexer(userId, sampleSettings);

      await configureIndexer(userId, {
        url: 'https://indexer-updated.example.com',
        token: '',
        qualities: ['2160p'],
        languages: ['VFF'],
      });

      const saved = getIndexerSettings(userId);
      expect(saved?.url).toBe('https://indexer-updated.example.com');
      expect(saved?.token).toBe('tok-123');
      expect(saved?.qualities).toEqual(['2160p']);
      expect(saved?.languages).toEqual(['VFF']);
    });

    it('should strictly reject 1080p and VOSTFR releases when 2160p and VFF are configured', () => {
      const settings: IndexerSettings = {
        url: 'https://indexer.example.com',
        token: 'tok-123',
        qualities: ['2160p'],
        languages: ['VFF'],
      };

      expect(matchesIndexerFilters({ title: 'Movie.2024.1080p.VOSTFR.WEB-DL' } as any, settings)).toBe(false);
      expect(matchesIndexerFilters({ title: 'Movie.2024.2160p.VOSTFR.WEB-DL' } as any, settings)).toBe(false);
      expect(matchesIndexerFilters({ title: 'Movie.2024.1080p.VFF.WEB-DL' } as any, settings)).toBe(false);
      expect(matchesIndexerFilters({ title: 'Movie.2024.2160p.VFF.WEB-DL' } as any, settings)).toBe(true);
      expect(matchesIndexerFilters({ title: 'Movie.2024.4K.UHD.TRUEFRENCH' } as any, settings)).toBe(true);
    });

    it('should throw error when indexer connection check fails', async () => {
      vi.mocked(torznabModule.checkTorznabConnection).mockRejectedValueOnce(
        new Error('Connection refused'),
      );

      await expect(configureIndexer(userId, sampleSettings)).rejects.toThrow(
        'Failed to connect to Indexer',
      );
    });
  });

  describe('Search Releases (Movies & Series)', () => {
    beforeEach(() => {
      const user = createUser('userSearch').user;
      userId = user.id;
      user.settings.indexer = sampleSettings;
      updateUser(user);
    });

    it('should search movies on Torznab and format results with metadata', async () => {
      vi.mocked(tmdbModule.proxyTmdb).mockResolvedValueOnce({
        id: 550,
        title: 'Fight Club',
      });

      vi.mocked(torznabModule.searchTorznab).mockResolvedValueOnce({
        rss: {
          channel: {
            item: [
              {
                title: 'Fight.Club.1999.1080p.MULTI.BluRay.x264',
                link: 'https://indexer.example.com/download/1',
                guid: 'guid-1',
                pubDate: '2024-01-01',
                'torznab:attr': [
                  { name: 'tmdbid', value: '550' },
                  { name: 'size', value: '1073741824' },
                  { name: 'seeders', value: '50' },
                  { name: 'leechers', value: '10' },
                ],
              },
            ],
          },
        },
      });

      const results = await searchMovieIndexer(userId, 550, 100, 0);
      expect(results).toHaveLength(1);
      expect(results[0].title).toBe('Fight.Club.1999.1080p.MULTI.BluRay.x264');
      expect(results[0].quality).toBe('1080p');
      expect(results[0].language).toBe('MULTI');
    });

    it('should search series on Torznab and extract season/episode info', async () => {
      vi.mocked(tmdbModule.proxyTmdb).mockResolvedValueOnce({
        id: 1399,
        name: 'Game of Thrones',
      });

      vi.mocked(torznabModule.searchTorznab).mockResolvedValueOnce({
        rss: {
          channel: {
            item: [
              {
                title: 'Game.of.Thrones.S01E03.1080p.VFF.WEB-DL',
                link: 'https://indexer.example.com/download/2',
                guid: 'guid-2',
                pubDate: '2024-01-01',
                'torznab:attr': [
                  { name: 'tmdbid', value: '1399' },
                  { name: 'size', value: '2000000000' },
                  { name: 'seeders', value: '30' },
                  { name: 'leechers', value: '5' },
                ],
              },
            ],
          },
        },
      });

      const results = await searchSeriesIndexer(userId, 1399, 100, 0, 1);
      expect(results).toHaveLength(1);
      expect(results[0].seasonNumber).toBe(1);
      expect(results[0].episodeNumber).toBe(3);
      expect(results[0].quality).toBe('1080p');
    });

    it('should query by tmdbid without non-Latin original_title and fall back to localized title when empty', async () => {
      vi.mocked(tmdbModule.proxyTmdb).mockResolvedValueOnce({
        id: 940721,
        title: 'Godzilla Minus One',
        original_title: 'ゴジラ-1.0',
      });

      vi.mocked(torznabModule.searchTorznab)
        .mockResolvedValueOnce({ rss: { channel: { item: [] } } })
        .mockResolvedValueOnce({
          rss: {
            channel: {
              item: [
                {
                  title: 'Godzilla.Minus.One.2023.1080p.MULTI.BluRay.x264',
                  link: 'https://indexer.example.com/download/940721',
                  guid: 'guid-940721',
                  pubDate: '2024-05-01',
                  'torznab:attr': [
                    { name: 'tmdbid', value: '940721' },
                    { name: 'seeders', value: '42' },
                  ],
                },
              ],
            },
          },
        });

      const results = await searchMovieIndexer(userId, 940721, 100, 0);

      expect(results).toHaveLength(1);
      expect(results[0].title).toBe('Godzilla.Minus.One.2023.1080p.MULTI.BluRay.x264');
      expect(torznabModule.searchTorznab).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ url: sampleSettings.url }),
        undefined,
        940721,
        100,
        0,
        { type: 'movie', season: undefined, cat: '2000' },
      );
      expect(torznabModule.searchTorznab).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ url: sampleSettings.url }),
        'Godzilla Minus One',
        undefined,
        100,
        0,
        { type: 'search', cat: '2000' },
      );
    });

    it('should ignore unrelated RSS items when indexer ignores tmdbid and fall back to title search', async () => {
      vi.mocked(tmdbModule.proxyTmdb).mockResolvedValueOnce({
        id: 940721,
        title: 'Godzilla Minus One',
        original_title: 'ゴジラ-1.0',
      });

      vi.mocked(torznabModule.searchTorznab)
        .mockResolvedValueOnce({
          rss: {
            channel: {
              item: [
                {
                  title: 'Completely.Different.Movie.2025.1080p',
                  link: 'https://indexer.example.com/download/999',
                  guid: 'guid-999',
                  'torznab:attr': [{ name: 'tmdbid', value: '12345' }],
                },
              ],
            },
          },
        })
        .mockResolvedValueOnce({
          rss: {
            channel: {
              item: [
                {
                  title: 'Godzilla.Minus.One.2023.2160p.MULTI.WEB-DL',
                  link: 'https://indexer.example.com/download/940721',
                  guid: 'guid-940721-2',
                },
              ],
            },
          },
        });

      const results = await searchMovieIndexer(userId, 940721, 100, 0);

      expect(results).toHaveLength(1);
      expect(results[0].title).toBe('Godzilla.Minus.One.2023.2160p.MULTI.WEB-DL');
      expect(torznabModule.searchTorznab).toHaveBeenCalledTimes(2);
    });

    it('should fall back to title search on recoverable Torznab 201/202 parameter error', async () => {
      vi.mocked(tmdbModule.proxyTmdb).mockResolvedValueOnce({
        id: 940721,
        title: 'Godzilla Minus One',
        original_title: 'ゴジラ-1.0',
      });

      vi.mocked(torznabModule.searchTorznab)
        .mockRejectedValueOnce(new Error('Torznab error: 201 Incorrect parameter'))
        .mockResolvedValueOnce({
          rss: {
            channel: {
              item: [
                {
                  title: 'Godzilla.Minus.One.2023.1080p.VFQ.WEB-DL',
                  link: 'https://indexer.example.com/download/940721',
                  guid: 'guid-940721-3',
                },
              ],
            },
          },
        });

      const results = await searchMovieIndexer(userId, 940721, 100, 0);

      expect(results).toHaveLength(1);
      expect(results[0].title).toBe('Godzilla.Minus.One.2023.1080p.VFQ.WEB-DL');
      expect(torznabModule.searchTorznab).toHaveBeenCalledTimes(2);
    });

    it('should filter out non-movie categories such as audio soundtracks (3000) when searching movies', async () => {
      vi.mocked(tmdbModule.proxyTmdb).mockResolvedValueOnce({
        id: 1003596,
        title: 'Avengers: Doomsday',
        original_title: 'Avengers: Doomsday',
      });

      vi.mocked(torznabModule.searchTorznab).mockResolvedValueOnce({
        rss: {
          channel: {
            item: [
              {
                title: 'Avengers.Doomsday.Original.Soundtrack.FLAC',
                link: 'https://indexer.example.com/download/ost',
                guid: 'guid-ost',
                'torznab:attr': [
                  { name: 'tmdbid', value: '1003596' },
                  { name: 'category', value: '3000' },
                  { name: 'category', value: '3040' },
                ],
              },
              {
                title: 'Avengers.Doomsday.2026.1080p.MULTI.WEB-DL',
                link: 'https://indexer.example.com/download/movie',
                guid: 'guid-movie',
                'torznab:attr': [
                  { name: 'tmdbid', value: '1003596' },
                  { name: 'category', value: '2000' },
                  { name: 'category', value: '2040' },
                ],
              },
            ],
          },
        },
      });

      const results = await searchMovieIndexer(userId, 1003596, 100, 0);

      expect(results).toHaveLength(1);
      expect(results[0].title).toBe('Avengers.Doomsday.2026.1080p.MULTI.WEB-DL');
      expect(results[0].categories).toEqual(['2000', '2040']);
    });
  });

  describe('Stored Results & Rejections', () => {
    beforeEach(() => {
      const user = createUser('userRejections').user;
      userId = user.id;
      user.settings.indexer = sampleSettings;
      updateUser(user);
    });

    it('should retrieve stored movie and series results', async () => {
      writeStore('indexer-movie-result', userId, [
        {
          title: 'Stored Movie',
          link: 'l1',
          guid: 'g1',
        },
      ]);
      writeStore('indexer-series-result', userId, [
        {
          title: 'Stored Series',
          link: 'l2',
          guid: 'g2',
        },
      ]);

      const movies = await getMoviesIndexerResult(userId);
      const series = await getSeriesIndexerResult(userId);

      expect(movies).toHaveLength(1);
      expect(movies[0].title).toBe('Stored Movie');
      expect(series).toHaveLength(1);
      expect(series[0].title).toBe('Stored Series');
    });

    it('should reject a result by GUID (movie, series, or unknown) and add to blacklist', async () => {
      writeStore('indexer-movie-result', userId, [
        { tmdbId: 550, title: 'Movie 1', link: 'l1', guid: 'guid-keep' },
        { tmdbId: 550, title: 'Movie 2', link: 'l2', guid: 'guid-remove' },
      ]);
      writeStore('indexer-series-result', userId, [
        { tmdbId: 1399, title: 'Series 1', link: 'l3', guid: 'guid-series-remove' },
      ]);

      await rejectIndexerResultByGuid(userId, 'guid-remove');
      await rejectIndexerResultByGuid(userId, 'guid-series-remove');
      await rejectIndexerResultByGuid(userId, 'unknown-guid');

      const movies = await getMoviesIndexerResult(userId);
      expect(movies).toHaveLength(1);
      expect(movies[0].guid).toBe('guid-keep');
    });

    it('should reject multiple results by GUIDs in batch', async () => {
      writeStore('indexer-movie-result', userId, [
        { tmdbId: 550, title: '1', link: 'l1', guid: 'g1' },
        { tmdbId: 550, title: '2', link: 'l2', guid: 'g2' },
        { tmdbId: 550, title: '3', link: 'l3', guid: 'g3' },
      ]);

      await rejectAllIndexerResultsByGuids(userId, ['g1', 'g2']);

      const movies = await getMoviesIndexerResult(userId);
      expect(movies).toHaveLength(1);
      expect(movies[0].guid).toBe('g3');
    });
  });

  describe('Wishlist Processing & Indexer Cron', () => {
    it('should process wishlist items, match RSS results and create notifications', async () => {
      const { user } = createUser('userWishlistProcessing');
      user.settings.indexer = sampleSettings;
      updateUser(user);

      // Add movie and series to wishlist with all required fields
      writeStore('whishlist', user.id, [
        {
          tmdb: 550,
          type: 'movie',
          title: 'Fight Club',
          original_title: 'Fight Club',
          releaseDate: '1999-10-15',
          addedAt: '2024-01-01',
        },
        {
          tmdb: 1399,
          type: 'series',
          title: 'Game of Thrones',
          original_title: 'Game of Thrones',
          releaseDate: '2011-04-17',
          addedAt: '2024-01-01',
          all_seasons: true,
        },
      ]);

      // Mock rssTorznab returning matching movie and series
      vi.mocked(torznabModule.rssTorznab).mockImplementation(async (settings, type) => {
        if (type === 'movie') {
          return {
            rss: {
              channel: {
                item: [
                  {
                    title: 'Fight.Club.1999.1080p.MULTI',
                    link: 'https://link1',
                    guid: 'guid-fc-1',
                    'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'size', value: '1000' }],
                  },
                ],
              },
            },
          } as any;
        } else {
          return {
            rss: {
              channel: {
                item: [
                  {
                    title: 'Game.of.Thrones.S01E01.1080p.MULTI',
                    link: 'https://link2',
                    guid: 'guid-got-1',
                    'torznab:attr': [{ name: 'tmdbid', value: '1399' }, { name: 'size', value: '2000' }],
                  },
                ],
              },
            },
          } as any;
        }
      });

      await processWishlistIndexer();

      const notifs = getNotifications(user.id);
      expect(notifs.notifications.length).toBeGreaterThanOrEqual(1);
    });

    it('should automatically start download when item has autoGrab enabled', async () => {
      const user = createUser('userAutoDl').user;
      user.settings.indexer = { ...sampleSettings };
      updateUser(user);

      writeStore('wishlist', user.id, [
        {
          tmdb: 550,
          type: 'movie',
          title: 'Fight Club',
          original_title: 'Fight Club',
          releaseDate: '1999-10-15',
          addedAt: '2024-01-01',
          autoGrab: true,
        },
      ]);

      vi.mocked(torznabModule.rssTorznab).mockResolvedValue({
        rss: {
          channel: {
            item: [
              {
                title: 'Fight.Club.1999.1080p.MULTI',
                link: 'https://link-fc',
                guid: 'guid-fc-auto',
                'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'size', value: '1000' }],
              },
            ],
          },
        },
      } as any);

      const transmissionModule = await import('../../../server/modules/transmission');

      await processWishlistIndexer();

      expect(transmissionModule.startDownload).toHaveBeenCalledWith(
        user.id,
        'guid-fc-auto',
        'movie',
        expect.objectContaining({ tmdbId: 550 }),
      );

      const notifs = getNotifications(user.id);
      expect(notifs.notifications.some((n) => n.title.includes('automatique'))).toBe(true);
    });

    it('should NOT automatically start download when item has autoGrab false (classic favorite)', async () => {
      const user = createUser('userClassicDl').user;
      user.settings.indexer = { ...sampleSettings };
      updateUser(user);

      writeStore('wishlist', user.id, [
        {
          tmdb: 550,
          type: 'movie',
          title: 'Fight Club',
          original_title: 'Fight Club',
          releaseDate: '1999-10-15',
          addedAt: '2024-01-01',
          autoGrab: false,
        },
      ]);

      vi.mocked(torznabModule.rssTorznab).mockResolvedValue({
        rss: {
          channel: {
            item: [
              {
                title: 'Fight.Club.1999.1080p.MULTI',
                link: 'https://link-fc',
                guid: 'guid-fc-classic',
                'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'size', value: '1000' }],
              },
            ],
          },
        },
      } as any);

      const transmissionModule = await import('../../../server/modules/transmission');
      vi.mocked(transmissionModule.startDownload).mockClear();

      await processWishlistIndexer();

      expect(transmissionModule.startDownload).not.toHaveBeenCalled();

      const notifs = getNotifications(user.id);
      expect(notifs.notifications.some((n) => n.title.includes('Film disponible'))).toBe(true);

      const movieResults = await getMoviesIndexerResult(user.id);
      expect(movieResults).toHaveLength(1);
      expect(movieResults[0].guid).toBe('guid-fc-classic');
    });

    it('should remove wishlist item and blacklist release when auto-download occurs to prevent loops', async () => {
      const user = createUser('userAutoDlWishlistRemoval').user;
      user.settings.indexer = { ...sampleSettings };
      user.settings.transmission = {
        host: 'http://transmission.local',
        port: 9091,
        authRequired: false,
        username: '',
        password: '',
        moviesFolder: '/movies',
        seriesFolder: '/series',
      };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01', autoGrab: true },
      ]);

      vi.mocked(torznabModule.rssTorznab).mockResolvedValue({
        rss: {
          channel: {
            item: [
              {
                title: 'Fight.Club.1999.1080p.MULTI',
                link: 'https://link-fc',
                guid: 'guid-fc-auto-1',
                'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'size', value: '1000' }],
              },
            ],
          },
        },
      } as any);

      const transmissionModule = await import('../../../server/modules/transmission');
      const { consumeWishlistItemForDownload } = await import('../../../server/modules/wishlist');
      vi.mocked(transmissionModule.startDownload).mockImplementationOnce(async (uid, guid, type, opts) => {
        await consumeWishlistItemForDownload(uid, guid, type as any, opts);
      });

      // Execute wishlist auto-download
      await processWishlistIndexer();

      // Wishlist item should be removed
      const { getWishlistSync } = await import('../../../server/modules/wishlist');
      const wishlistAfter = getWishlistSync(user.id);
      expect(wishlistAfter).toHaveLength(0);

      // Release must be blacklisted to prevent downloading again
      const blacklist = (readStore('indexer-blacklist', user.id) || []) as string[];
      expect(blacklist).toContain('movie:550:guid-fc-auto-1');

      // Second run: RSS still runs to keep availability cache fresh, but no duplicate download is triggered
      vi.mocked(torznabModule.rssTorznab).mockClear();
      vi.mocked(transmissionModule.startDownload).mockClear();
      await processWishlistIndexer();
      expect(torznabModule.rssTorznab).toHaveBeenCalledTimes(2);
      expect(transmissionModule.startDownload).not.toHaveBeenCalled();

      const { getAvailabilityEntry } = await import('../../../server/modules/availabilityCache');
      const cached = getAvailabilityEntry(sampleSettings.url, 'movie', 550);
      expect(cached?.status).toBe('available');
      expect(cached?.source).toBe('rss');
    });

    it('should handle multiple releases and auto-download failures in processWishlistIndexer', async () => {
      const user = createUser('userMultiReleases').user;
      user.settings.indexer = { ...sampleSettings };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01', autoGrab: true },
        { tmdb: 680, type: 'movie', title: 'Pulp Fiction', original_title: 'Pulp Fiction', releaseDate: '1994', addedAt: '2024-01-01', autoGrab: true },
        { tmdb: 1399, type: 'series', title: 'Game of Thrones', original_title: 'Game of Thrones', releaseDate: '2011', addedAt: '2024-01-01', all_seasons: true, autoGrab: true },
      ]);

      vi.mocked(torznabModule.rssTorznab).mockImplementation(async (settings, type) => {
        if (type === 'movie') {
          return {
            rss: {
              channel: {
                item: [
                  { title: 'Fight.Club.1999.1080p.MULTI', link: 'l1', guid: 'g-fc', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'size', value: '100' }] },
                  { title: 'Pulp.Fiction.1994.1080p.MULTI', link: 'l2', guid: 'g-pf', 'torznab:attr': [{ name: 'tmdbid', value: '680' }, { name: 'size', value: '100' }] },
                ],
              },
            },
          } as any;
        } else {
          return {
            rss: {
              channel: {
                item: [
                  { title: 'Game.of.Thrones.S01E01.1080p.MULTI', link: 'l3', guid: 'g-got-1', 'torznab:attr': [{ name: 'tmdbid', value: '1399' }, { name: 'size', value: '100' }] },
                  { title: 'Game.of.Thrones.S01E02.1080p.MULTI', link: 'l4', guid: 'g-got-2', 'torznab:attr': [{ name: 'tmdbid', value: '1399' }, { name: 'size', value: '100' }] },
                ],
              },
            },
          } as any;
        }
      });

      const transmissionModule = await import('../../../server/modules/transmission');
      vi.mocked(transmissionModule.startDownload).mockRejectedValueOnce(new Error('Transmission disk full'));

      await processWishlistIndexer();

      const notifs = getNotifications(user.id);
      expect(notifs.notifications.length).toBeGreaterThanOrEqual(2);
    });

    it('should filter releases during wishlist processing based on user quality and language preferences', async () => {
      const user = createUser('userQualityLangFilter').user;
      user.settings.indexer = {
        url: 'https://indexer.example.com',
        token: 'tok-123',
        qualities: ['1080p'],
        languages: ['VFF'],
      };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01' },
      ]);

      // Release 1: 720p VFF (rejected due to quality)
      // Release 2: 1080p MULTI (rejected due to language)
      // Release 3: 1080p VFF (accepted)
      vi.mocked(torznabModule.rssTorznab).mockResolvedValue({
        rss: {
          channel: {
            item: [
              { title: 'Fight.Club.1999.720p.VFF', link: 'l1', guid: 'g-720-vff', 'torznab:attr': [{ name: 'tmdbid', value: '550' }] },
              { title: 'Fight.Club.1999.1080p.MULTI', link: 'l2', guid: 'g-1080-multi', 'torznab:attr': [{ name: 'tmdbid', value: '550' }] },
              { title: 'Fight.Club.1999.1080p.VFF', link: 'l3', guid: 'g-1080-vff', 'torznab:attr': [{ name: 'tmdbid', value: '550' }] },
            ],
          },
        },
      } as any);

      await processWishlistIndexer();

      const movieResults = await getMoviesIndexerResult(user.id);
      expect(movieResults).toHaveLength(1);
      expect(movieResults[0].guid).toBe('g-1080-vff');
    });

    it('should allow all qualities and languages if "all" or empty is specified in settings', async () => {
      const user = createUser('userAllFilter').user;
      user.settings.indexer = {
        url: 'https://indexer.example.com',
        token: 'tok-123',
        qualities: ['all'],
        languages: [],
      };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01' },
      ]);

      vi.mocked(torznabModule.rssTorznab).mockResolvedValue({
        rss: {
          channel: {
            item: [
              { title: 'Fight.Club.1999.720p.VO', link: 'l1', guid: 'g-720-vo', 'torznab:attr': [{ name: 'tmdbid', value: '550' }] },
            ],
          },
        },
      } as any);

      await processWishlistIndexer();

      const movieResults = await getMoviesIndexerResult(user.id);
      expect(movieResults).toHaveLength(1);
      expect(movieResults[0].guid).toBe('g-720-vo');
    });

    it('should update indexer process when pullAuto setting changes', () => {
      updateGlobalConfig({ pullAuto: true });
      expect(() => updateIndexerProcess()).not.toThrow();

      updateGlobalConfig({ pullAuto: false });
      expect(() => updateIndexerProcess()).not.toThrow();
    });
  });

  describe('purgeIndexerResultsForMedia & resetIndexerStateForMedia', () => {
    it('should purge results and add to blacklist for movie and series', async () => {
      const { purgeIndexerResultsForMedia } = await import('../../../server/modules/indexer');

      writeStore('indexer-movie-result', userId, [
        { tmdbId: '550', guid: 'g-movie', title: 'Fight Club' } as any,
      ]);
      writeStore('indexer-series-result', userId, [
        { tmdbId: '1399', guid: 'g-series-s1e1', title: 'GoT S1E1', seasonNumber: 1, episodeNumber: 1 } as any,
        { tmdbId: '1399', guid: 'g-series-s2e1', title: 'GoT S2E1', seasonNumber: 2, episodeNumber: 1 } as any,
      ]);

      purgeIndexerResultsForMedia(userId, 550, 'movie', undefined, undefined, 'g-movie');
      purgeIndexerResultsForMedia(userId, 1399, 'series', 1, 1, 'g-series-s1e1');

      const remainingMovies = await getMoviesIndexerResult(userId);
      const remainingSeries = await getSeriesIndexerResult(userId);

      expect(remainingMovies).toHaveLength(0);
      expect(remainingSeries).toHaveLength(1);
      expect(remainingSeries[0].seasonNumber).toBe(2);
    });

    it('should reset indexer state and clean blacklist entries with resetIndexerStateForMedia', async () => {
      const { resetIndexerStateForMedia } = await import('../../../server/modules/indexer');

      writeStore('indexer-movie-result', userId, [
        { tmdbId: '550', guid: 'g1', title: 'Fight Club' } as any,
        { tmdbId: '680', guid: 'g2', title: 'Pulp Fiction' } as any,
      ]);
      writeStore('indexer-series-result', userId, [
        { tmdbId: '1399', guid: 'g3', title: 'GoT S1E1', seasonNumber: 1, episodeNumber: 1 } as any,
        { tmdbId: '1399', guid: 'g4', title: 'GoT S2E1', seasonNumber: 2, episodeNumber: 1 } as any,
      ]);
      writeStore('indexer-blacklist', userId, [
        'movie:550:g1',
        'movie:680:g2',
        'series:1399:g3',
        'series:1399:g4',
      ]);

      // Reset movie 550
      resetIndexerStateForMedia(userId, 550, 'movie');
      let movies = await getMoviesIndexerResult(userId);
      expect(movies.find((m) => Number(m.tmdbId) === 550)).toBeUndefined();
      expect(movies.find((m) => Number(m.tmdbId) === 680)).toBeDefined();

      // Reset series 1399 season 1
      resetIndexerStateForMedia(userId, 1399, 'series', 1, 1);
      let series = await getSeriesIndexerResult(userId);
      expect(series.find((s) => s.seasonNumber === 1)).toBeUndefined();
      expect(series.find((s) => s.seasonNumber === 2)).toBeDefined();

      // Reset without type
      resetIndexerStateForMedia(userId, 680);
      movies = await getMoviesIndexerResult(userId);
      expect(movies).toHaveLength(0);
    });
  });

  describe('Auto-Grab Selection, Retries & Targeted Search', () => {
    it('should pick only the highest-seeders release per movie in processWishlistIndexer', async () => {
      const user = createUser('userBestCandidate').user;
      user.settings.indexer = { ...sampleSettings };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01', autoGrab: true },
      ]);

      vi.mocked(torznabModule.rssTorznab).mockImplementation(async (_settings, type) => {
        if (type === 'movie') {
          return {
            rss: {
              channel: {
                item: [
                  { title: 'Fight.Club.1999.1080p.MULTI.LowSeeds', link: 'l1', guid: 'g-low', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '3' }] },
                  { title: 'Fight.Club.1999.1080p.MULTI.HighSeeds', link: 'l2', guid: 'g-high', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '42' }] },
                ],
              },
            },
          } as any;
        }
        return { rss: { channel: { item: [] } } } as any;
      });

      const transmissionModule = await import('../../../server/modules/transmission');
      vi.mocked(transmissionModule.startDownload).mockClear();

      await processWishlistIndexer();

      expect(transmissionModule.startDownload).toHaveBeenCalledTimes(1);
      expect(transmissionModule.startDownload).toHaveBeenCalledWith(
        user.id,
        'g-high',
        'movie',
        expect.objectContaining({ tmdbId: 550 }),
      );
    });

    it('should not store failed auto-grab releases so they are retried on the next pass', async () => {
      const user = createUser('userRetryFailed').user;
      user.settings.indexer = { ...sampleSettings };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01', autoGrab: true },
      ]);

      vi.mocked(torznabModule.rssTorznab).mockImplementation(async (_settings, type) => {
        if (type === 'movie') {
          return {
            rss: {
              channel: {
                item: [
                  { title: 'Fight.Club.1999.1080p.MULTI', link: 'l1', guid: 'g-retry', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '10' }] },
                ],
              },
            },
          } as any;
        }
        return { rss: { channel: { item: [] } } } as any;
      });

      const transmissionModule = await import('../../../server/modules/transmission');
      vi.mocked(transmissionModule.startDownload).mockClear();
      vi.mocked(transmissionModule.startDownload).mockRejectedValueOnce(new Error('Transmission unreachable'));

      await processWishlistIndexer();
      expect(await getMoviesIndexerResult(user.id)).toHaveLength(0);

      // Second pass should retry and succeed
      await processWishlistIndexer();
      expect(transmissionModule.startDownload).toHaveBeenCalledTimes(2);
    });

    it('should use cached results first and fall back to searchTorznab in triggerAutoGrabForWishlistItem', async () => {
      const { triggerAutoGrabForWishlistItem } = await import('../../../server/modules/indexer');
      const user = createUser('userTargetedAutoGrab').user;
      user.settings.indexer = { ...sampleSettings };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01', autoGrab: true },
        { tmdb: 680, type: 'movie', title: 'Pulp Fiction', original_title: 'Pulp Fiction', releaseDate: '1994', addedAt: '2024-01-01', autoGrab: true },
      ]);

      // Cached result for 550
      writeStore('indexer-movie-result', user.id, [
        { title: 'Fight.Club.1999.1080p.MULTI', link: 'l1', guid: 'g-cached-550', tmdbId: '550', seeders: 15 },
      ]);

      const transmissionModule = await import('../../../server/modules/transmission');
      vi.mocked(transmissionModule.startDownload).mockClear();
      vi.mocked(torznabModule.searchTorznab).mockClear();

      // Case 1: Cached hit -> should NOT call searchTorznab
      await triggerAutoGrabForWishlistItem(user.id, 550, 'movie');
      expect(torznabModule.searchTorznab).not.toHaveBeenCalled();
      expect(transmissionModule.startDownload).toHaveBeenCalledWith(
        user.id,
        'g-cached-550',
        'movie',
        expect.objectContaining({ tmdbId: 550 }),
      );

      // Case 2: No cached hit for 680 -> should call searchTorznab
      vi.mocked(tmdbModule.proxyTmdb).mockResolvedValueOnce({
        id: 680,
        title: 'Pulp Fiction',
        original_title: 'Pulp Fiction',
      });
      vi.mocked(torznabModule.searchTorznab).mockResolvedValueOnce({
        rss: {
          channel: {
            item: [
              { title: 'Pulp.Fiction.1994.1080p.MULTI', link: 'l2', guid: 'g-search-680', 'torznab:attr': [{ name: 'tmdbid', value: '680' }, { name: 'seeders', value: '20' }] },
            ],
          },
        },
      } as any);

      await triggerAutoGrabForWishlistItem(user.id, 680, 'movie');
      expect(torznabModule.searchTorznab).toHaveBeenCalledTimes(1);
      expect(transmissionModule.startDownload).toHaveBeenCalledWith(
        user.id,
        'g-search-680',
        'movie',
        expect.objectContaining({ tmdbId: 680 }),
      );
    });

    it('should filter by minSeeders, size range, and excludedKeywords, and prioritize quality order', async () => {
      const user = createUser('userAdvancedFilters').user;
      user.settings.indexer = {
        url: 'https://indexer.example.com',
        token: 'tok-123',
        qualities: ['2160p', '1080p'],
        languages: ['MULTI'],
        minSeeders: 5,
        minSizeMb: 500,
        maxSizeMb: 5000,
        excludedKeywords: ['CAM', '3D'],
      };
      updateUser(user);

      writeStore('wishlist', user.id, [
        { tmdb: 550, type: 'movie', title: 'Fight Club', original_title: 'Fight Club', releaseDate: '1999', addedAt: '2024-01-01', autoGrab: true },
      ]);

      const mb = 1024 * 1024;
      vi.mocked(torznabModule.rssTorznab).mockImplementation(async (_settings, type) => {
        if (type === 'movie') {
          return {
            rss: {
              channel: {
                item: [
                  // Excluded keyword CAM
                  { title: 'Fight.Club.1999.1080p.MULTI.CAM', link: 'l1', guid: 'g-cam', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '50' }, { name: 'size', value: String(1500 * mb) }] },
                  // Too few seeders
                  { title: 'Fight.Club.1999.2160p.MULTI', link: 'l2', guid: 'g-low-seed', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '2' }, { name: 'size', value: String(2000 * mb) }] },
                  // Too large (> 5000 MB)
                  { title: 'Fight.Club.1999.2160p.MULTI.REMUX', link: 'l3', guid: 'g-too-big', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '30' }, { name: 'size', value: String(10000 * mb) }] },
                  // Valid 1080p with MORE seeders
                  { title: 'Fight.Club.1999.1080p.MULTI', link: 'l4', guid: 'g-1080', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '100' }, { name: 'size', value: String(2000 * mb) }] },
                  // Valid 2160p with FEWER seeders -> should win because 2160p is #1 in qualities
                  { title: 'Fight.Club.1999.2160p.MULTI', link: 'l5', guid: 'g-2160', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'seeders', value: '10' }, { name: 'size', value: String(4000 * mb) }] },
                ],
              },
            },
          } as any;
        }
        return { rss: { channel: { item: [] } } } as any;
      });

      const transmissionModule = await import('../../../server/modules/transmission');
      vi.mocked(transmissionModule.startDownload).mockClear();

      await processWishlistIndexer();

      expect(transmissionModule.startDownload).toHaveBeenCalledTimes(1);
      expect(transmissionModule.startDownload).toHaveBeenCalledWith(
        user.id,
        'g-2160',
        'movie',
        expect.objectContaining({ tmdbId: 550 }),
      );
    });

    it('should expose configurable interval and status in getIndexerProcessStatus', async () => {
      const { getIndexerProcessStatus } = await import('../../../server/modules/indexer');
      updateGlobalConfig({ pullAuto: true, pullAutoIntervalMinutes: 15 });
      updateIndexerProcess();

      const status = getIndexerProcessStatus();
      expect(status.active).toBe(true);
      expect(status.intervalMinutes).toBe(15);
      expect(status.nextRunAt).not.toBeNull();

      updateGlobalConfig({ pullAuto: false });
      updateIndexerProcess();
      expect(getIndexerProcessStatus().active).toBe(false);
    });

    it('should handle series targeted auto-grab, classic favorite storage, and scanAllWishlistForUser', async () => {
      const { triggerAutoGrabForWishlistItem, scanAllWishlistForUser } = await import(
        '../../../server/modules/indexer'
      );
      const user = createUser('userSeriesScan').user;
      user.settings.indexer = { ...sampleSettings, minSizeMb: 500 };
      updateUser(user);

      writeStore('wishlist', user.id, [
        {
          tmdb: 550,
          type: 'movie',
          title: 'Fight Club',
          original_title: 'Fight Club',
          releaseDate: '1999',
          addedAt: '2024-01-01',
          autoGrab: false,
        },
        {
          tmdb: 1399,
          type: 'series',
          title: 'Game of Thrones',
          original_title: 'Game of Thrones',
          releaseDate: '2011',
          addedAt: '2024-01-01',
          all_seasons: true,
          autoGrab: true,
        },
      ]);

      const mb = 1024 * 1024;
      vi.mocked(tmdbModule.proxyTmdb).mockImplementation(async (path: string) => {
        if (path.includes('/movie/550')) {
          return { id: 550, title: 'Fight Club', original_title: 'Fight Club' };
        }
        return { id: 1399, name: 'Game of Thrones', original_name: 'Game of Thrones' };
      });

      vi.mocked(torznabModule.searchTorznab).mockImplementation(async (_s, _q, tmdbId) => {
        if (tmdbId === 550) {
          return {
            rss: {
              channel: {
                item: [
                  // Too small (< 500 MB) -> rejected
                  { title: 'Fight.Club.1999.1080p.MULTI.Tiny', link: 'l0', guid: 'g-tiny', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'size', value: String(100 * mb) }] },
                  // Valid classic match -> stored when storeNonAutoGrabMatches = true
                  { title: 'Fight.Club.1999.1080p.MULTI', link: 'l1', guid: 'g-classic-550', 'torznab:attr': [{ name: 'tmdbid', value: '550' }, { name: 'size', value: String(1500 * mb) }] },
                ],
              },
            },
          } as any;
        }
        return {
          rss: {
            channel: {
              item: [
                { title: 'Game.of.Thrones.S01E01.1080p.MULTI', link: 'l2', guid: 'g-got-e1', 'torznab:attr': [{ name: 'tmdbid', value: '1399' }, { name: 'seeders', value: '20' }, { name: 'size', value: String(1200 * mb) }] },
                { title: 'Game.of.Thrones.S01E02.1080p.MULTI', link: 'l3', guid: 'g-got-e2', 'torznab:attr': [{ name: 'tmdbid', value: '1399' }, { name: 'seeders', value: '25' }, { name: 'size', value: String(1200 * mb) }] },
              ],
            },
          },
        } as any;
      });

      const transmissionModule = await import('../../../server/modules/transmission');
      vi.mocked(transmissionModule.startDownload).mockClear();

      const scanRes = await scanAllWishlistForUser(user.id);
      expect(scanRes.foundCount).toBe(3);
      expect(scanRes.downloadedCount).toBe(2);

      // Classic favorite should be stored in indexer-movie-result
      const storedMovies = await getMoviesIndexerResult(user.id);
      expect(storedMovies.some((m) => m.guid === 'g-classic-550')).toBe(true);

      // Missing wishlist item returns 0/0 cleanly
      const missingRes = await triggerAutoGrabForWishlistItem(user.id, 999999, 'movie');
      expect(missingRes).toEqual({ foundCount: 0, downloadedCount: 0 });
    });
  });

  describe('RSS Availability Sync & TMDB Resolution', () => {
    it('resolves imdbId via TMDB /find and skips invalid tmdbIds returning 404', async () => {
      const tmdbModule = await import('../../../server/modules/tmdb');
      const { ErrorCode } = await import('../../../server/modules/errors');
      const { messages } = await import('../../../server/modules/i18n');
      const {
        fetchTmdbMetadataForAvailability,
        prefetchDeepRssPage,
        syncRssItemsToAvailabilityCache,
      } = await import('../../../server/modules/indexer');
      const { getAvailabilityEntry } = await import('../../../server/modules/availabilityCache');

      const url = 'https://indexer.example.com';

      vi.mocked(tmdbModule.proxyTmdb).mockImplementation(async (path: string) => {
        if (path === '/find/tt0133093') {
          return {
            movie_results: [
              {
                id: 603,
                title: 'The Matrix',
                poster_path: '/matrix.jpg',
                release_date: '1999-03-31',
                vote_average: 8.7,
              },
            ],
          };
        }
        if (path.includes('/tv/404404')) {
          throw new ErrorCode(messages.tmdb.invalidResponse);
        }
        return {
          id: 550,
          title: 'Fight Club',
          poster_path: '/fc.jpg',
          release_date: '1999-10-15',
          vote_average: 8.4,
          genres: [{ name: 'Drama' }],
        };
      });

      const okMeta = await fetchTmdbMetadataForAvailability('movie', 550);
      expect(okMeta.status).toBe('ok');
      const notFoundMeta = await fetchTmdbMetadataForAvailability('series', 404404);
      expect(notFoundMeta.status).toBe('not_found');

      const persistedMovies = await syncRssItemsToAvailabilityCache(url, 'movie', [
        {
          title: 'The.Matrix.1999.1080p.MULTI',
          link: 'https://idx/m1',
          guid: 'guid-matrix',
          imdbId: 'tt0133093',
          quality: '1080p',
          language: 'MULTI',
          seeders: 15,
        },
      ]);
      expect(persistedMovies).toBe(1);
      expect(getAvailabilityEntry(url, 'movie', 603)?.status).toBe('available');

      const persistedInvalid = await syncRssItemsToAvailabilityCache(url, 'series', [
        {
          title: 'Bad.Id.Show.S01',
          link: 'https://idx/s1',
          guid: 'guid-bad',
          tmdbId: '404404',
        },
      ]);
      expect(persistedInvalid).toBe(0);
      expect(getAvailabilityEntry(url, 'series', 404404)).toBeNull();

      // Deep RSS page prefetch
      const user = createUser('deepRssUser').user;
      user.settings.indexer = { ...sampleSettings };
      updateUser(user);
      vi.mocked(torznabModule.rssTorznab).mockResolvedValueOnce({
        rss: {
          channel: {
            item: [
              {
                title: 'Fight.Club.1999.1080p',
                link: 'https://idx/fc',
                guid: 'guid-fc-deep',
                'torznab:attr': [{ name: 'tmdbid', value: '550' }],
              },
            ],
          },
        },
      } as any);

      const deepRes = await prefetchDeepRssPage(user.id, 'movie', 3, 100);
      expect(deepRes.fetched).toBe(1);
      expect(deepRes.persisted).toBe(1);
      expect(torznabModule.rssTorznab).toHaveBeenCalledWith(
        expect.objectContaining({ url: sampleSettings.url }),
        'movie',
        100,
        300,
        undefined,
      );
    });
  });
});

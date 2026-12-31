import { Router } from 'express';
import { authentication } from '../modules/auth';
import { IndexerSettings } from '../../common/settings';
import {
  configureIndexer,
  getIndexerSettings,
  getMoviesIndexerResult,
  getSeriesIndexerResult,
  searchMovieIndexer,
  searchSeriesIndexer,
  rejectIndexerResultByGuid,
  rejectAllIndexerResultsByGuids,
  matchesIndexerFilters,
  fetchTmdbMetadataForAvailability,
} from '../modules/indexer';
import {
  clearAvailabilityCache,
  deleteAvailabilityEntry,
  getAvailabilityBatch,
  getAvailabilityEntry,
  getAvailabilityStats,
  queryAvailableCatalog,
  updateAvailabilityTmdbMeta,
} from '../modules/availabilityCache';
import { getPrefetchQuotaStatus } from '../modules/availabilityPrefetcher';
import {
  AvailabilityBatchItemQuery,
  IndexerMovieResponse,
  IndexerSeriesResponse,
} from '../../common/indexer';
import { cache } from '../cache';

const router = Router();
router.use(authentication);

router.get('/indexer/configure', async (req, res) => {
  const userId = req.user.id;
  let indexerSettings = getIndexerSettings(userId);
  const hasToken = Boolean(indexerSettings?.token && indexerSettings.token.trim().length > 0);
  if (indexerSettings && 'token' in indexerSettings) delete indexerSettings.token;

  res.status(200).json({ ...(indexerSettings || {}), hasToken });
});

router.post('/indexer/configure', async (req, res) => {
  if (!req.body) {
    res.status(400).json({ error: 'Request body is required' });
    return;
  }
  const currentSettings = getIndexerSettings(req.user.id);
  const incomingToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const token =
    incomingToken && !incomingToken.includes('•') ? incomingToken : currentSettings?.token || '';

  const parseOptionalPositiveNumber = (val: unknown): number | null => {
    if (val === undefined || val === null || val === '') return null;
    const num = Number(val);
    return Number.isFinite(num) && num > 0 ? num : null;
  };

  const setting: IndexerSettings = {
    url: String(req.body?.url || '').trim(),
    token,
    qualities: Array.isArray(req.body?.qualities) ? req.body.qualities.map(String) : [],
    languages: Array.isArray(req.body?.languages) ? req.body.languages.map(String) : [],
    autoDownload: Boolean(req.body?.autoDownload),
    minSeeders: parseOptionalPositiveNumber(req.body?.minSeeders),
    minSizeMb: parseOptionalPositiveNumber(req.body?.minSizeMb),
    maxSizeMb: parseOptionalPositiveNumber(req.body?.maxSizeMb),
    excludedKeywords: Array.isArray(req.body?.excludedKeywords)
      ? req.body.excludedKeywords.map((k: unknown) => String(k).trim()).filter(Boolean)
      : [],
    prefetchEnabled: Boolean(req.body?.prefetchEnabled),
    prefetchIntervalSeconds: parseOptionalPositiveNumber(req.body?.prefetchIntervalSeconds),
    prefetchDailyLimit: parseOptionalPositiveNumber(req.body?.prefetchDailyLimit),
    prefetchMediaTypes: Array.isArray(req.body?.prefetchMediaTypes)
      ? Array.from(new Set<string>(req.body.prefetchMediaTypes.map(String))).filter(
          (t): t is 'movie' | 'series' => t === 'movie' || t === 'series',
        )
      : ['movie', 'series'],
    prefetchSearchKeywords: Array.isArray(req.body?.prefetchSearchKeywords)
      ? Array.from(
          new Set<string>(
            req.body.prefetchSearchKeywords.map((k: unknown) => String(k).trim()).filter(Boolean),
          ),
        )
      : [],
  };
  await configureIndexer(req.user.id, setting);
  res.status(200).json({ message: 'Indexer settings configured successfully' });
});

router.get('/indexer/search/movies/:id', cache(120), async (req, res) => {
  const id = Number(req.params.id);
  const limit = Number(req.query.limit) || 100;
  const offset = Number(req.query.offset) || 0;
  const items = await searchMovieIndexer(req.user.id, id, limit, offset);
  const settings = getIndexerSettings(req.user.id);
  const availability = getAvailabilityEntry(
    settings?.url,
    'movie',
    id,
    settings,
    matchesIndexerFilters,
  );
  const data: IndexerMovieResponse = {
    ok: true,
    items: items,
    ...(availability ? { lastCheckedAt: availability.lastCheckedAt } : {}),
  };
  res.status(200).json(data);
});

router.get('/indexer/search/series/:id', cache(120), async (req, res) => {
  const id = Number(req.params.id);
  const limit = Number(req.query.limit) || 100;
  const offset = Number(req.query.offset) || 0;
  const season = typeof req.query.season === 'string' ? req.query.season : undefined;

  const items = await searchSeriesIndexer(req.user.id, id, limit, offset, season);
  const settings = getIndexerSettings(req.user.id);
  const availability = getAvailabilityEntry(
    settings?.url,
    'series',
    id,
    settings,
    matchesIndexerFilters,
  );
  const data: IndexerSeriesResponse = {
    ok: true,
    items: items,
    ...(availability ? { lastCheckedAt: availability.lastCheckedAt } : {}),
  };
  res.status(200).json(data);
});

router.post('/indexer/availability/batch', async (req, res) => {
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  const items: AvailabilityBatchItemQuery[] = rawItems
    .slice(0, 200)
    .filter((item: unknown): item is AvailabilityBatchItemQuery => {
      if (!item || typeof item !== 'object') return false;
      const candidate = item as Record<string, unknown>;
      return (
        (candidate.type === 'movie' || candidate.type === 'series') &&
        Number.isFinite(Number(candidate.tmdbId)) &&
        Number(candidate.tmdbId) > 0
      );
    })
    .map((item: AvailabilityBatchItemQuery) => ({
      type: item.type,
      tmdbId: Number(item.tmdbId),
    }));

  const settings = getIndexerSettings(req.user.id);
  const availabilityMap = getAvailabilityBatch(
    settings?.url,
    items,
    settings,
    matchesIndexerFilters,
  );
  res.status(200).json({ ok: true, items: availabilityMap });
});

router.get('/indexer/availability/catalog', async (req, res) => {
  const rawType = String(req.query.type || 'all');
  const type = rawType === 'movie' || rawType === 'series' ? rawType : 'all';
  const rawSort = String(req.query.sort || 'updated');
  const sort = rawSort === 'rating' || rawSort === 'year' ? rawSort : 'updated';

  const parseNum = (val: unknown): number | undefined => {
    if (val === undefined || val === null || val === '') return undefined;
    const n = Number(val);
    return Number.isFinite(n) ? n : undefined;
  };

  const settings = getIndexerSettings(req.user.id);
  const catalog = queryAvailableCatalog(
    settings?.url,
    {
      type,
      page: parseNum(req.query.page),
      limit: parseNum(req.query.limit),
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      genre: typeof req.query.genre === 'string' ? req.query.genre : undefined,
      yearFrom: parseNum(req.query.yearFrom),
      yearTo: parseNum(req.query.yearTo),
      minRating: parseNum(req.query.minRating),
      sort,
    },
    settings,
    matchesIndexerFilters,
  );

  // Lazy backfill for legacy RSS entries lacking TMDB metadata (e.g. "Série #53179")
  const itemsMissingMeta = catalog.items.filter(
    (item) => !item.posterPath && /^(Film|Série) #\d+$/.test(item.title),
  );
  if (itemsMissingMeta.length > 0) {
    const invalidKeys = new Set<string>();
    await Promise.all(
      itemsMissingMeta.map(async (item) => {
        const lookup = await fetchTmdbMetadataForAvailability(item.type, item.tmdbId);
        if (lookup.status === 'not_found') {
          deleteAvailabilityEntry(settings?.url, item.type, item.tmdbId);
          invalidKeys.add(`${item.type}:${item.tmdbId}`);
          return;
        }
        if (lookup.status !== 'ok') return;
        const meta = lookup.meta;
        updateAvailabilityTmdbMeta(settings?.url, item.type, item.tmdbId, meta);
        if (meta.title) item.title = meta.title;
        if (meta.posterPath !== undefined) item.posterPath = meta.posterPath;
        if (meta.releaseYear) item.year = meta.releaseYear;
        if (typeof meta.voteAverage === 'number') {
          item.rating = Number(meta.voteAverage.toFixed(1));
        }
        if (meta.genres) item.genres = meta.genres;
      }),
    );
    if (invalidKeys.size > 0) {
      catalog.items = catalog.items.filter(
        (item) => !invalidKeys.has(`${item.type}:${item.tmdbId}`),
      );
      catalog.total = Math.max(0, catalog.total - invalidKeys.size);
    }
  }

  res.status(200).json({ ok: true, ...catalog });
});

router.get('/indexer/availability/stats', async (req, res) => {
  const settings = getIndexerSettings(req.user.id);
  const stats = getAvailabilityStats(settings?.url);
  const prefetch = getPrefetchQuotaStatus(settings);
  res.status(200).json({ ok: true, stats, prefetch });
});

router.delete('/indexer/availability/cache', async (req, res) => {
  const settings = getIndexerSettings(req.user.id);
  const deleted = clearAvailabilityCache(settings?.url);
  res.status(200).json({ ok: true, deleted });
});

router.get('/indexer/availability/:type/:id', async (req, res) => {
  const rawType = req.params.type;
  if (rawType !== 'movie' && rawType !== 'series') {
    res.status(400).json({ error: 'Invalid media type' });
    return;
  }
  const tmdbId = Number(req.params.id);
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
    res.status(400).json({ error: 'Invalid tmdbId' });
    return;
  }
  const settings = getIndexerSettings(req.user.id);
  const entry = getAvailabilityEntry(
    settings?.url,
    rawType,
    tmdbId,
    settings,
    matchesIndexerFilters,
  );
  res.status(200).json({ ok: true, item: entry });
});

router.get('/indexer/results/movies', async (req, res) => {
  const items = await getMoviesIndexerResult(req.user.id);
  res.status(200).json({
    ok: true,
    items: items,
  });
});
router.get('/indexer/results/series', async (req, res) => {
  const items = await getSeriesIndexerResult(req.user.id);
  res.status(200).json({
    ok: true,
    items: items,
  });
});

router.post('/indexer/results/reject', async (req, res) => {
  const guid = String(req.body?.guid || '').trim();
  if (!guid) {
    res.status(400).json({ error: 'guid is required' });
    return;
  }
  await rejectIndexerResultByGuid(req.user.id, guid);
  res.status(200).json({ ok: true });
});

router.post('/indexer/results/reject-all', async (req, res) => {
  const guids: string[] = Array.isArray(req.body?.guids)
    ? req.body.guids.map(String).filter(Boolean)
    : [];
  if (!guids.length) {
    res.status(400).json({ error: 'guids array is required' });
    return;
  }
  await rejectAllIndexerResultsByGuids(req.user.id, guids);
  res.status(200).json({ ok: true });
});

export { router };

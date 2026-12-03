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
} from '../modules/indexer';
import { IndexerMovieResponse, IndexerSeriesResponse } from '../../common/indexer';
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
  };
  await configureIndexer(req.user.id, setting);
  res.status(200).json({ message: 'Indexer settings configured successfully' });
});

router.get('/indexer/search/movies/:id', cache(120), async (req, res) => {
  const id = Number(req.params.id);
  const limit = Number(req.query.limit) || 100;
  const offset = Number(req.query.offset) || 0;
  const items = await searchMovieIndexer(req.user.id, id, limit, offset);
  const data: IndexerMovieResponse = {
    ok: true,
    items: items,
  };
  res.status(200).json(data);
});

router.get('/indexer/search/series/:id', cache(120), async (req, res) => {
  const id = Number(req.params.id);
  const limit = Number(req.query.limit) || 100;
  const offset = Number(req.query.offset) || 0;
  const season = typeof req.query.season === 'string' ? req.query.season : undefined;

  const items = await searchSeriesIndexer(req.user.id, id, limit, offset, season);
  const data: IndexerSeriesResponse = {
    ok: true,
    items: items,
  };
  res.status(200).json(data);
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

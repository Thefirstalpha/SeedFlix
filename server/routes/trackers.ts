import { Router } from 'express';
import { authentication } from '../modules/auth';
import {
  connectWithPersonalToken,
  disconnectProvider,
  getProviderOrThrow,
  getProviderWatchlist,
  getTrackerStatuses,
  importProviderWatchlist,
  markMediaWatched,
  pollProviderDeviceAuth,
  saveProviderCredentials,
  startProviderDeviceAuth,
  syncWatchedHistory,
} from '../modules/trackers';

const router = Router();

router.use(authentication);

router.get('/trackers/status', (req, res) => {
  const statuses = getTrackerStatuses(req.user.id);
  res.json({ trackers: statuses });
});

router.get('/trackers/watched', async (req, res) => {
  const refresh = req.query.refresh === 'true';
  const watched = await syncWatchedHistory(req.user.id, refresh);
  res.json(watched);
});

router.post('/trackers/:provider/credentials', (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  const { clientId, clientSecret } = req.body as {
    clientId?: string;
    clientSecret?: string;
  };
  saveProviderCredentials(req.user.id, provider.id, clientId || '', clientSecret);
  res.json({ ok: true });
});

router.post('/trackers/:provider/token', async (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  const { token } = req.body as { token?: string };
  const result = await connectWithPersonalToken(req.user.id, provider.id, token || '');
  res.json({ ok: true, ...result });
});

router.post('/trackers/:provider/auth/device', async (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  const auth = await startProviderDeviceAuth(req.user.id, provider.id);
  res.json(auth);
});

router.post('/trackers/:provider/auth/poll', async (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  const { deviceCode } = req.body as { deviceCode?: string };
  if (!deviceCode) {
    res.status(400).json({ error: 'deviceCode is required' });
    return;
  }
  const result = await pollProviderDeviceAuth(req.user.id, provider.id, deviceCode);
  res.json(result);
});

router.delete('/trackers/:provider', (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  disconnectProvider(req.user.id, provider.id);
  res.json({ ok: true });
});

router.get('/trackers/:provider/watchlist', async (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  const language = req.query.language === 'en' ? 'en' : 'fr';
  const refresh = req.query.refresh === 'true';
  const items = await getProviderWatchlist(req.user.id, provider.id, language, refresh);
  res.json({ provider: provider.id, items });
});

router.post('/trackers/:provider/import', async (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  const { autoGrab, tmdbIds } = req.body as { autoGrab?: boolean; tmdbIds?: number[] };
  const result = await importProviderWatchlist(req.user.id, provider.id, {
    autoGrab: Boolean(autoGrab),
    tmdbIds,
  });
  res.json({ ok: true, ...result });
});

router.post('/trackers/:provider/watched', async (req, res) => {
  const provider = getProviderOrThrow(req.params.provider);
  const { tmdbId, type } = req.body as { tmdbId?: number; type?: string };
  const parsedId = Number(tmdbId);
  if (!Number.isFinite(parsedId) || parsedId <= 0) {
    res.status(400).json({ error: 'Valid tmdbId is required' });
    return;
  }
  await markMediaWatched(
    req.user.id,
    provider.id,
    parsedId,
    type === 'series' ? 'series' : 'movie',
  );
  res.json({ ok: true });
});

export { router };

import { Router } from 'express';
import { authentication, withAdmin } from '../modules/auth';
import { resetDatabase } from '../modules/db';
import { getUser, updateUser } from '../modules/user';
import {
  addWebPushSubscription,
  getWebPushPublicKey,
  listWebPushSubscriptions,
  normalizeDiscordWebhookUrl,
  removeWebPushSubscription,
  sendDiscordNotification,
} from '../modules/notification';
import { clampPullAutoInterval, readGlobalConfig, updateGlobalConfig } from '../modules/setting';
import { getIndexerProcessStatus, updateIndexerProcess } from '../modules/indexer';
import { detectWebAuthnFromRequest, validateWebAuthnConfigInput } from '../modules/passkey';

const router = Router();
router.use(authentication);

router.post('/settings/reset', withAdmin, async (req, res) => {
  resetDatabase();
  res.clearCookie('session');
  res.status(200).json({ ok: true, loggedOut: true, message: 'Database reset successfully' });
});

router.get('/settings/pull-auto', withAdmin, async (req, res) => {
  const config = readGlobalConfig();
  res.status(200).json({
    pullAuto: config.pullAuto,
    ...getIndexerProcessStatus(),
  });
});

router.post('/settings/pull-auto', withAdmin, async (req, res) => {
  const { pullAuto, intervalMinutes } = req.body;
  const patch: { pullAuto: boolean; pullAutoIntervalMinutes?: number } = {
    pullAuto: Boolean(pullAuto),
  };
  if (intervalMinutes !== undefined) {
    patch.pullAutoIntervalMinutes = clampPullAutoInterval(intervalMinutes);
  }
  updateGlobalConfig(patch);
  updateIndexerProcess(); // Update the indexer process based on the new pullAuto setting
  res.status(200).json({ ok: true, ...getIndexerProcessStatus() });
});

router.post('/settings/language', async (req, res) => {
  const { language } = req.body;
  const user = getUser(req.user.id);
  if (!user) throw new Error('User not found');
  user.settings.language = language;
  updateUser(user);
  res.status(200).json({ message: `Language updated to ${language}` });
});

router.post('/settings/spoiler', async (req, res) => {
  const { spoiler } = req.body;
  const user = getUser(req.user.id);
  if (!user) throw new Error('User not found');
  user.settings.spoilerMode = spoiler;
  updateUser(user);
  res.status(200).json({ message: `Spoiler mode updated to ${spoiler}` });
});

router.post('/settings/discord', async (req, res) => {
  const { webhookUrl } = req.body;
  try {
    const safeWebhookUrl = normalizeDiscordWebhookUrl(webhookUrl);

    await sendDiscordNotification(safeWebhookUrl, {
      title: 'Test Notification',
      message: 'This is a test notification from SeedFlix.',
      type: 'info',
    });

    const user = getUser(req.user.id);
    if (!user) throw new Error('User not found');
    user.notifications['discord'] = { webhookUrl: safeWebhookUrl };
    updateUser(user);

    res.status(200).json({ message: 'Discord webhook URL updated' });
  } catch (error) {
    console.error('Failed to send test Discord notification:', error);
    return res
      .status(400)
      .json({ error: 'Failed to send test Discord notification. Please check the webhook URL.' });
  }
});

router.get('/settings/web-push', (req, res) => {
  res.json({
    publicKey: getWebPushPublicKey(),
    subscriptions: listWebPushSubscriptions(req.user.id),
  });
});

router.post('/settings/web-push', (req, res) => {
  try {
    const subscription = addWebPushSubscription(req.user.id, req.body);
    res.status(201).json({ subscription });
  } catch (error) {
    res
      .status(400)
      .json({ error: error instanceof Error ? error.message : 'Invalid subscription' });
  }
});

router.delete('/settings/web-push/:id', (req, res) => {
  if (!removeWebPushSubscription(req.user.id, String(req.params.id))) {
    res.status(404).json({ error: 'Browser subscription not found' });
    return;
  }
  res.json({ ok: true });
});

router.get('/settings/webauthn', withAdmin, (req, res) => {
  const globalConfig = readGlobalConfig();
  const detected = detectWebAuthnFromRequest(req);
  res.status(200).json({
    rpId: globalConfig.webauthnRpId || '',
    origin: globalConfig.webauthnOrigin || '',
    envRpId: process.env.WEBAUTHN_RP_ID?.trim() || '',
    envOrigin: process.env.WEBAUTHN_ORIGIN?.trim() || '',
    detectedRpId: detected.rpId,
    detectedOrigin: detected.origin,
  });
});

router.post('/settings/webauthn', withAdmin, (req, res) => {
  try {
    const validated = validateWebAuthnConfigInput(req.body?.rpId, req.body?.origin);
    updateGlobalConfig(validated);
    res.status(200).json({
      ok: true,
      rpId: validated.webauthnRpId || '',
      origin: validated.webauthnOrigin || '',
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid WebAuthn configuration',
    });
  }
});

export { router };

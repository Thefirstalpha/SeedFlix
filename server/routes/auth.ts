import { Request, Router } from 'express';
import { messages } from '../modules/i18n';
import { db } from '../modules/db';
import {
  authentication,
  createSession,
  getSessionCookieOptions,
  hashSessionToken,
  listUserSessions,
  resetPassword,
  revokeOtherUserSessions,
  revokeUserSessionById,
  verifyPasswordHash,
} from '../modules/auth';
import {
  deleteUserPasskey,
  finishPasskeyAuthentication,
  finishPasskeyRegistration,
  getPasskeyUserId,
  getUserPasskeys,
  PasskeyChallengeError,
  PasskeyNotFoundError,
  renameUserPasskey,
  resolveWebAuthnContext,
  startPasskeyAuthentication,
  startPasskeyRegistration,
} from '../modules/passkey';
import { getUser, sanitizeUser, updateUser } from '../modules/user';

const router = Router();

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const PASSKEY_RATE_WINDOW_MS = 15 * 60 * 1000;
const PASSKEY_MAX_REQUESTS = 30;
const CHALLENGE_COOKIE_NAME = 'webauthn_challenge';
const CHALLENGE_COOKIE_MAX_AGE_MS = 5 * 60 * 1000;
const failedLoginAttempts = new Map<string, { count: number; resetAt: number }>();
const passkeyRateAttempts = new Map<string, { count: number; resetAt: number }>();

export function resetLoginRateLimit(): void {
  failedLoginAttempts.clear();
  passkeyRateAttempts.clear();
}

function checkAndRecordPasskeyRateLimit(req: Request, now = Date.now()): boolean {
  const key = req.ip || 'unknown';
  const entry = passkeyRateAttempts.get(key);
  if (!entry || now >= entry.resetAt) {
    passkeyRateAttempts.set(key, { count: 1, resetAt: now + PASSKEY_RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > PASSKEY_MAX_REQUESTS;
}

function getLoginAttemptKey(req: Request, username: string): string {
  return `${req.ip || 'unknown'}:${username.toLowerCase()}`;
}

function isLoginRateLimited(key: string, now: number): boolean {
  const entry = failedLoginAttempts.get(key);
  if (!entry) return false;
  if (now >= entry.resetAt) {
    failedLoginAttempts.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordFailedLogin(key: string, now: number): void {
  const entry = failedLoginAttempts.get(key);
  if (!entry || now >= entry.resetAt) {
    failedLoginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function isStrongPassword(password: string): boolean {
  if (password.length < 8) return false;
  if (!/[a-z]/.test(password)) return false;
  if (!/[A-Z]/.test(password)) return false;
  if (!/\d/.test(password)) return false;
  if (!/[^A-Za-z\d]/.test(password)) return false;
  return true;
}

router.get('/auth/me', authentication, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

router.post('/auth/login', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const rememberMe = req.body?.rememberMe !== false;

  if (!username || !password) {
    res.status(400).json({ error: messages.auth.usernamePasswordRequired });
    return;
  }

  const now = Date.now();
  const rateKey = getLoginAttemptKey(req, username);
  if (isLoginRateLimited(rateKey, now)) {
    res.status(429).json({ error: 'Trop de tentatives de connexion. Réessayez plus tard.' });
    return;
  }

  const result = db
    .prepare('SELECT user_id, hash, salt FROM auth_users WHERE username = ?;')
    .get(username);
  if (!result || !verifyPasswordHash(password, String(result.salt), String(result.hash))) {
    recordFailedLogin(rateKey, now);
    res.status(401).json({ error: messages.auth.invalidCredentials });
    return;
  }

  failedLoginAttempts.delete(rateKey);

  const user_id = Number(result.user_id);
  const user = getUser(user_id);

  createSession(req, res, user_id, rememberMe);
  res.json({ ok: true, user: sanitizeUser(user) });
});

router.post('/auth/reset-password', authentication, (req, res) => {
  const password = String(req.body?.password || '');
  if (!isStrongPassword(password)) {
    res.status(400).json({
      error:
        'Le mot de passe doit contenir au moins 8 caracteres, avec majuscule, minuscule, chiffre et caractere special.',
    });
    return;
  }
  const currentSessionToken =
    typeof req.cookies['session'] === 'string' ? req.cookies['session'] : undefined;
  resetPassword(req.user.id, password, currentSessionToken);
  const user = getUser(req.user.id);
  if (!user) throw new Error('User not found');
  user.flags.mustUpdatePassword = false;
  user.flags.initialPassword = false;
  updateUser(user);
  res.json({ ok: true });
});

router.post('/auth/accept-legal', authentication, (req, res) => {
  const user = getUser(req.user.id);
  if (!user) throw new Error('User not found');
  user.flags.legalAccepted = true;
  updateUser(user);
  res.json({ ok: true });
});

router.post('/auth/logout', authentication, (req, res) => {
  const sessionToken = req.cookies['session'];
  if (sessionToken && typeof sessionToken === 'string') {
    const tokenHash = hashSessionToken(sessionToken);
    db.prepare('DELETE FROM auth_sessions WHERE token IN (?, ?) AND user_id = ?').run(
      tokenHash,
      sessionToken,
      req.user.id,
    );
    const { maxAge: _maxAge, ...clearOpts } = getSessionCookieOptions(req);
    res.clearCookie('session', clearOpts);
  }
  res.json({ message: 'Logout successful' });
});

// ─────────────────────────────────────────────────────────────────────────────
// Active Sessions Management
// ─────────────────────────────────────────────────────────────────────────────

router.get('/auth/sessions', authentication, (req, res) => {
  const sessions = listUserSessions(req.user.id, req.sessionId);
  res.json({ sessions });
});

router.delete('/auth/sessions', authentication, (req, res) => {
  if (!req.sessionId) {
    res.status(400).json({ error: 'Current session not found' });
    return;
  }
  const revoked = revokeOtherUserSessions(req.user.id, req.sessionId);
  res.json({ ok: true, revoked });
});

router.delete('/auth/sessions/:id', authentication, (req, res) => {
  const sessionId = String(req.params.id || '');
  const deleted = revokeUserSessionById(req.user.id, sessionId);
  if (!deleted) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  const isCurrent = sessionId === req.sessionId;
  if (isCurrent) {
    const { maxAge: _maxAge, ...clearOpts } = getSessionCookieOptions(req);
    res.clearCookie('session', clearOpts);
  }
  res.json({ ok: true, loggedOut: isCurrent });
});

// ─────────────────────────────────────────────────────────────────────────────
// Passkeys (WebAuthn / FIDO2)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/auth/passkeys', authentication, (req, res) => {
  const { rpId } = resolveWebAuthnContext(req);
  const credentials = getUserPasskeys(req.user.id);
  res.json({
    rpId,
    userId: getPasskeyUserId(req.user.id),
    credentials,
  });
});

router.post('/auth/passkeys/register/options', authentication, async (req, res, next) => {
  try {
    const { challengeId, options } = await startPasskeyRegistration(req, req.user);
    res.cookie(
      CHALLENGE_COOKIE_NAME,
      challengeId,
      getSessionCookieOptions(req, CHALLENGE_COOKIE_MAX_AGE_MS),
    );
    res.json(options);
  } catch (error) {
    next(error);
  }
});

router.post('/auth/passkeys/register/verify', authentication, async (req, res) => {
  const challengeId =
    typeof req.cookies[CHALLENGE_COOKIE_NAME] === 'string'
      ? req.cookies[CHALLENGE_COOKIE_NAME]
      : undefined;
  const { maxAge: _maxAge, ...clearOpts } = getSessionCookieOptions(req);
  res.clearCookie(CHALLENGE_COOKIE_NAME, clearOpts);

  const responsePayload = req.body?.credential || req.body;
  const customName = typeof req.body?.name === 'string' ? req.body.name : undefined;

  if (!responsePayload || typeof responsePayload !== 'object' || !responsePayload.id) {
    res.status(400).json({ error: 'Invalid passkey registration payload' });
    return;
  }

  try {
    const passkey = await finishPasskeyRegistration(
      req,
      req.user,
      challengeId,
      responsePayload,
      customName,
    );
    res.json({ ok: true, passkey });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Passkey registration failed',
    });
  }
});

router.patch('/auth/passkeys/:id', authentication, (req, res) => {
  const id = String(req.params.id || '');
  const name = String(req.body?.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Passkey name is required' });
    return;
  }
  const updated = renameUserPasskey(req.user.id, id, name);
  if (!updated) {
    res.status(404).json({ error: 'Passkey not found' });
    return;
  }
  res.json({ ok: true });
});

router.delete('/auth/passkeys/:id', authentication, (req, res) => {
  const id = String(req.params.id || '');
  const deleted = deleteUserPasskey(req.user.id, id);
  if (!deleted) {
    res.status(404).json({ error: 'Passkey not found' });
    return;
  }
  res.json({ ok: true });
});

router.post('/auth/passkeys/login/options', async (req, res, next) => {
  if (checkAndRecordPasskeyRateLimit(req)) {
    res.status(429).json({ error: 'Trop de tentatives de connexion. Réessayez plus tard.' });
    return;
  }
  try {
    const { challengeId, options } = await startPasskeyAuthentication(req);
    res.cookie(
      CHALLENGE_COOKIE_NAME,
      challengeId,
      getSessionCookieOptions(req, CHALLENGE_COOKIE_MAX_AGE_MS),
    );
    res.json(options);
  } catch (error) {
    next(error);
  }
});

router.post('/auth/passkeys/login/verify', async (req, res) => {
  if (checkAndRecordPasskeyRateLimit(req)) {
    res.status(429).json({ error: 'Trop de tentatives de connexion. Réessayez plus tard.' });
    return;
  }
  const challengeId =
    typeof req.cookies[CHALLENGE_COOKIE_NAME] === 'string'
      ? req.cookies[CHALLENGE_COOKIE_NAME]
      : undefined;
  const { maxAge: _maxAge, ...clearOpts } = getSessionCookieOptions(req);
  res.clearCookie(CHALLENGE_COOKIE_NAME, clearOpts);

  const responsePayload = req.body?.credential || req.body;
  const rememberMe = req.body?.rememberMe !== false;

  if (!responsePayload || typeof responsePayload !== 'object' || !responsePayload.id) {
    res.status(400).json({ error: 'Invalid passkey authentication payload' });
    return;
  }

  try {
    const { userId } = await finishPasskeyAuthentication(challengeId, responsePayload);
    const user = getUser(userId);
    if (!user) {
      res.status(404).json({ error: messages.auth.userNotFound });
      return;
    }

    createSession(req, res, user.id, rememberMe);
    res.json({ ok: true, user: sanitizeUser(user) });
  } catch (error) {
    if (error instanceof PasskeyNotFoundError) {
      res.status(404).json({ error: 'Passkey not found' });
      return;
    }
    if (error instanceof PasskeyChallengeError) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(401).json({
      error: error instanceof Error ? error.message : 'Passkey authentication failed',
    });
  }
});

export { router };

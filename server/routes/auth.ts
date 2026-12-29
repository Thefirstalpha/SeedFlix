import { Request, Router } from 'express';
import { messages } from '../modules/i18n';
import { randomBytes } from 'node:crypto';
import { db } from '../modules/db';
import { config } from '../config';
import { authentication, resetPassword, verifyPasswordHash } from '../modules/auth';
import { getUser, sanitizeUser, updateUser } from '../modules/user';

const router = Router();

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const failedLoginAttempts = new Map<string, { count: number; resetAt: number }>();

export function resetLoginRateLimit(): void {
  failedLoginAttempts.clear();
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

function getSessionCookieOptions(req: Request) {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecure,
    maxAge: config.sessionDurationMs,
  };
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

  const token = randomBytes(24).toString('hex');

  db.prepare('INSERT INTO auth_sessions (id, user_id, token) VALUES (?, ?, ?);').run(
    randomBytes(16).toString('hex'),
    user_id,
    token,
  );

  res.cookie('session', token, getSessionCookieOptions(req));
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
  if (sessionToken) {
    db.prepare('DELETE FROM auth_sessions WHERE token = ? AND user_id = ?').run(
      sessionToken,
      req.user.id,
    );
    const { maxAge: _maxAge, ...clearOpts } = getSessionCookieOptions(req);
    res.clearCookie('session', clearOpts);
  }
  res.json({ message: 'Logout successful' });
});

export { router };

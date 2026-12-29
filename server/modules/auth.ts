import { NextFunction, Request, Response } from 'express';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from '../config';
import { db, runInTransaction } from './db';
import { getUser, updateUser } from './user';
import { messages } from './i18n';
import { ErrorCode } from './errors';

export interface ActiveSessionSummary {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  rememberMe: boolean;
  userAgent: string | null;
  ipAddress: string | null;
  isCurrent: boolean;
}

export function formatSqliteUtcDatetime(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function parseSqliteUtcDatetime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getSessionCookieOptions(req: Request, maxAgeMs = config.longSessionDurationMs) {
  const isSecure = Boolean(req.secure || req.headers?.['x-forwarded-proto'] === 'https');
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecure,
    maxAge: maxAgeMs,
  };
}

export function createSession(
  req: Request,
  res: Response,
  userId: number,
  rememberMe = true,
): { id: string; token: string; expiresAt: string } {
  const id = randomBytes(16).toString('hex');
  const token = randomBytes(24).toString('hex');
  const durationMs = rememberMe ? config.longSessionDurationMs : config.shortSessionDurationMs;
  const now = new Date();
  const nowSql = formatSqliteUtcDatetime(now);
  const expiresAtSql = formatSqliteUtcDatetime(new Date(now.getTime() + durationMs));
  const userAgent =
    typeof req.headers?.['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 512)
      : null;
  const ipAddress = req.ip ? String(req.ip).slice(0, 128) : null;

  db.prepare(
    `INSERT INTO auth_sessions (id, user_id, token, created_at, last_used_at, expires_at, remember_me, user_agent, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, token, nowSql, nowSql, expiresAtSql, rememberMe ? 1 : 0, userAgent, ipAddress);

  if (typeof res.cookie === 'function') {
    res.cookie('session', token, getSessionCookieOptions(req, durationMs));
  }

  return { id, token, expiresAt: expiresAtSql };
}

export const authentication = (req: Request, res: Response, next: NextFunction) => {
  // Authentication Middleware
  const sessionToken = req.cookies['session'];
  if (!sessionToken) {
    return res.status(401).json({ error: messages.auth.authRequired });
  }
  const session = runInTransaction(() => {
    db.exec(
      "DELETE FROM auth_sessions WHERE (expires_at IS NOT NULL AND expires_at < datetime('now')) OR (expires_at IS NULL AND created_at < datetime('now', '-15 days'))",
    );
    return db
      .prepare(
        'SELECT id, user_id, created_at, last_used_at, expires_at, remember_me FROM auth_sessions WHERE token = ?',
      )
      .get(sessionToken) as
      | {
          id: string;
          user_id: number;
          created_at: string;
          last_used_at: string | null;
          expires_at: string | null;
          remember_me: number | null;
        }
      | undefined;
  });
  if (!session) {
    return res.status(401).json({ error: messages.auth.authRequired });
  }

  const userId = Number(session.user_id);
  const user = getUser(userId);
  if (!user) {
    return res.status(401).json({ error: messages.auth.failedReadSession });
  }

  // Sliding expiration for long ("remember me") sessions, and periodic last_used_at tracking
  const now = new Date();
  const lastUsed = parseSqliteUtcDatetime(session.last_used_at);
  const shouldRefresh =
    !lastUsed ||
    !session.expires_at ||
    now.getTime() - lastUsed.getTime() >= config.sessionRefreshThresholdMs;

  if (shouldRefresh) {
    const nowSql = formatSqliteUtcDatetime(now);
    const isLongSession = session.remember_me === null || Number(session.remember_me) === 1;
    if (isLongSession) {
      const nextExpiresAtSql = formatSqliteUtcDatetime(
        new Date(now.getTime() + config.longSessionDurationMs),
      );
      db.prepare('UPDATE auth_sessions SET last_used_at = ?, expires_at = ? WHERE id = ?').run(
        nowSql,
        nextExpiresAtSql,
        session.id,
      );
      if (typeof res.cookie === 'function') {
        res.cookie(
          'session',
          sessionToken,
          getSessionCookieOptions(req, config.longSessionDurationMs),
        );
      }
    } else {
      db.prepare('UPDATE auth_sessions SET last_used_at = ? WHERE id = ?').run(nowSql, session.id);
    }
  }

  req.user = user;
  req.sessionId = String(session.id);
  next();
};

export function listUserSessions(
  userId: number,
  currentSessionId?: string,
): ActiveSessionSummary[] {
  const rows = db
    .prepare(
      `SELECT id, created_at, last_used_at, expires_at, remember_me, user_agent, ip_address
       FROM auth_sessions
       WHERE user_id = ?
         AND ((expires_at IS NOT NULL AND expires_at >= datetime('now'))
           OR (expires_at IS NULL AND created_at >= datetime('now', '-15 days')))
       ORDER BY COALESCE(last_used_at, created_at) DESC`,
    )
    .all(userId) as Array<{
    id: string;
    created_at: string;
    last_used_at: string | null;
    expires_at: string | null;
    remember_me: number | null;
    user_agent: string | null;
    ip_address: string | null;
  }>;

  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || row.created_at,
    expiresAt: row.expires_at,
    rememberMe: row.remember_me === null ? true : Number(row.remember_me) === 1,
    userAgent: row.user_agent || null,
    ipAddress: row.ip_address || null,
    isCurrent: Boolean(currentSessionId && row.id === currentSessionId),
  }));
}

export function revokeUserSessionById(userId: number, sessionId: string): boolean {
  const info = db
    .prepare('DELETE FROM auth_sessions WHERE id = ? AND user_id = ?')
    .run(sessionId, userId);
  return Number(info.changes) > 0;
}

export function revokeOtherUserSessions(userId: number, currentSessionId: string): number {
  const info = db
    .prepare('DELETE FROM auth_sessions WHERE user_id = ? AND id != ?')
    .run(userId, currentSessionId);
  return Number(info.changes) || 0;
}

export const withAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (req.user.id !== 1) {
    res.status(403).json({ error: messages.auth.adminRequired });
    return;
  }
  next();
};

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function createAuth(username: string, password: string | null = null) {
  if (!password) {
    password = generateSimpleUserPassword();
  }
  const { salt, hash } = hashPassword(password);
  const result = db.prepare('SELECT user_id FROM auth_users WHERE username = ?').get(username);
  if (result) throw new ErrorCode(messages.auth.usernameAlreadyExists);
  const id = db
    .prepare('INSERT INTO auth_users (username, salt, hash) VALUES (?, ?, ?)')
    .run(username, salt, hash).lastInsertRowid;
  return { id, password: password };
}

export function verifyPasswordHash(password: string, salt: string, expectedHash: string): boolean {
  const { hash } = hashPassword(password, salt);
  const actualBuf = Buffer.from(hash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function revokeUserSessions(userId: number, exceptToken?: string): void {
  if (exceptToken) {
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token != ?').run(
      userId,
      exceptToken,
    );
  } else {
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);
  }
}

export function resetAuth(userId: number) {
  const generatedPassword = generateSimpleUserPassword();
  const { salt, hash } = hashPassword(generatedPassword);
  db.prepare(
    "UPDATE auth_users SET salt = ?, hash = ?, updated_at = datetime('now') WHERE user_id = ?",
  ).run(salt, hash, userId);
  revokeUserSessions(userId);
  const user = getUser(userId);
  if (!user) throw new Error('User not found');
  user.flags.mustUpdatePassword = true;
  updateUser(user);
  return generatedPassword;
}

export function resetPassword(userId: number, password: string, currentSessionToken?: string) {
  const { salt, hash } = hashPassword(password);
  db.prepare(
    "UPDATE auth_users SET salt = ?, hash = ?, updated_at = datetime('now') WHERE user_id = ?",
  ).run(salt, hash, userId);
  revokeUserSessions(userId, currentSessionToken);
}

export function getUsers(): { id: number; username: string }[] {
  const result = db.prepare('SELECT user_id, username FROM auth_users').all();
  return result.map((row: any) => ({ id: row.user_id, username: row.username }));
}

function generateSimpleUserPassword() {
  return randomBytes(6)
    .toString('base64')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 8);
}

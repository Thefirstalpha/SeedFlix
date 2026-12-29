import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { db, initDB, resetDatabase } from '../../../server/modules/db';
import { router as authRouter, resetLoginRateLimit } from '../../../server/routes/auth';
import { resetAuth } from '../../../server/modules/auth';
import { createUser, getUser, updateUser } from '../../../server/modules/user';
import { createSessionCookie, createTestApp } from './testApp';

describe('Route: /api/auth', () => {
  const app = createTestApp(authRouter);

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    resetLoginRateLimit();
  });

  describe('GET /api/auth/me', () => {
    it('should return 401 when not authenticated', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('should return current user when authenticated without exposing secrets', async () => {
      const { user } = createUser('alice');
      user.settings.indexer = {
        url: 'https://idx.test',
        token: 'super-secret-indexer-token',
        qualities: [],
        languages: [],
      };
      user.settings.transmission = {
        host: 'localhost',
        port: 9091,
        authRequired: true,
        username: 'tr',
        password: 'super-secret-tr-password',
        moviesFolder: '/movies',
        seriesFolder: '/series',
      };
      user.settings.ftp = {
        protocol: 'sftp',
        host: 'sftp.test',
        port: 22,
        secure: false,
        authRequired: true,
        username: 'sftp',
        password: 'super-secret-sftp-password',
        privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\nSECRET',
        passphrase: 'super-secret-passphrase',
        rootFolder: '/',
        storageLimit: null,
      };
      user.notifications.discord = {
        webhookUrl: 'https://discord.com/api/webhooks/123456789012345678/secret-token-value',
      };
      updateUser(user);

      const cookie = createSessionCookie(user.id);

      const res = await request(app).get('/api/auth/me').set('Cookie', cookie);

      expect(res.status).toBe(200);
      expect(res.body.user).toBeDefined();
      expect(res.body.user.username).toBe('alice');
      expect(res.body.user.settings.indexer.token).toBeUndefined();
      expect(res.body.user.settings.indexer.hasToken).toBe(true);
      expect(res.body.user.settings.transmission.password).toBeUndefined();
      expect(res.body.user.settings.transmission.hasPassword).toBe(true);
      expect(res.body.user.settings.ftp.password).toBeUndefined();
      expect(res.body.user.settings.ftp.privateKey).toBeUndefined();
      expect(res.body.user.settings.ftp.passphrase).toBeUndefined();
      expect(res.body.user.settings.ftp.hasPassword).toBe(true);
      expect(res.body.user.settings.ftp.hasPrivateKey).toBe(true);
      expect(res.body.user.settings.ftp.hasPassphrase).toBe(true);
      expect(res.body.user.notifications.discord.webhookUrl).toBe('configured');
    });
  });

  describe('POST /api/auth/login', () => {
    it('should return 400 when username or password is missing', async () => {
      const res = await request(app).post('/api/auth/login').send({ username: 'alice' });
      expect(res.status).toBe(400);
    });

    it('should return 401 on invalid credentials', async () => {
      createUser('bob', 'secretPass123!');
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'bob', password: 'wrongPassword' });
      expect(res.status).toBe(401);
    });

    it('should return 200 and set HttpOnly SameSite=Lax session cookie on valid login', async () => {
      createUser('charlie', 'Secret123!');
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .send({ username: 'charlie', password: 'Secret123!' });

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.user.username).toBe('charlie');
      const setCookie = String(res.headers['set-cookie']?.[0] || '');
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Lax');
      expect(setCookie).toContain('Secure');
    });

    it('should rate limit repeated failed login attempts with 429', async () => {
      createUser('bruteforce', 'Secret123!');
      for (let i = 0; i < 10; i += 1) {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ username: 'bruteforce', password: 'WrongPassword!' });
        expect(res.status).toBe(401);
      }

      const blocked = await request(app)
        .post('/api/auth/login')
        .send({ username: 'bruteforce', password: 'Secret123!' });
      expect(blocked.status).toBe(429);
    });
  });

  describe('POST /api/auth/reset-password', () => {
    it('should reject weak passwords with 400', async () => {
      const { user } = createUser('david', 'oldPass123!');
      const cookie = createSessionCookie(user.id);

      const res = await request(app)
        .post('/api/auth/reset-password')
        .set('Cookie', cookie)
        .send({ password: 'short' });

      expect(res.status).toBe(400);
    });

    it('should accept strong password, clear mustUpdatePassword flag, and revoke other sessions', async () => {
      const { user } = createUser('eve', 'oldPass123!');
      const currentCookie = createSessionCookie(user.id);
      const otherCookie = createSessionCookie(user.id);

      const res = await request(app)
        .post('/api/auth/reset-password')
        .set('Cookie', currentCookie)
        .send({ password: 'StrongPassword123!' });

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);

      const updated = getUser(user.id);
      expect(updated?.flags.mustUpdatePassword).toBe(false);
      expect(updated?.flags.initialPassword).toBe(false);

      // Current session remains valid, other session is revoked
      const resCurrent = await request(app).get('/api/auth/me').set('Cookie', currentCookie);
      expect(resCurrent.status).toBe(200);
      const resOther = await request(app).get('/api/auth/me').set('Cookie', otherCookie);
      expect(resOther.status).toBe(401);

      // Admin resetAuth revokes all sessions
      resetAuth(user.id);
      const resAfterAdminReset = await request(app).get('/api/auth/me').set('Cookie', currentCookie);
      expect(resAfterAdminReset.status).toBe(401);
    });
  });

  describe('POST /api/auth/accept-legal', () => {
    it('should set legalAccepted flag to true while preserving encrypted secrets at rest', async () => {
      const { user } = createUser('frank');
      user.settings.indexer = {
        url: 'https://idx.test',
        token: 'frank-secret-token',
        qualities: [],
        languages: [],
      };
      updateUser(user);
      const cookie = createSessionCookie(user.id);

      const res = await request(app).post('/api/auth/accept-legal').set('Cookie', cookie);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);

      const updated = getUser(user.id);
      expect(updated?.flags.legalAccepted).toBe(true);

      const rawRow = db
        .prepare('SELECT value FROM kv_store WHERE namespace = ? AND user_id = ?')
        .get('user', user.id) as any;
      const rawData = JSON.parse(rawRow.value);
      expect(rawData.settings.indexer.token).toMatch(/^enc:v1:/);
      expect(rawData.settings.indexer.token).not.toContain('frank-secret-token');
    });
  });

  describe('POST /api/auth/logout', () => {
    it('should delete session from DB and clear session cookie', async () => {
      const { user } = createUser('grace');
      const cookie = createSessionCookie(user.id);

      const res = await request(app).post('/api/auth/logout').set('Cookie', cookie);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Logout successful');
      expect(res.headers['set-cookie']).toBeDefined();
    });
  });
});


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

  describe('Long & sliding sessions + /api/auth/sessions', () => {
    it('should set a 90-day cookie when rememberMe is true and 24-hour cookie when false', async () => {
      createUser('sessionUser', 'Secret123!');

      const longRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'sessionUser', password: 'Secret123!', rememberMe: true });
      expect(longRes.status).toBe(200);
      expect(String(longRes.headers['set-cookie']?.[0] || '')).toContain('Max-Age=7776000');

      const shortRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'sessionUser', password: 'Secret123!', rememberMe: false });
      expect(shortRes.status).toBe(200);
      expect(String(shortRes.headers['set-cookie']?.[0] || '')).toContain('Max-Age=86400');
    });

    it('should reject expired sessions and slide long sessions on activity', async () => {
      const { user } = createUser('slidingUser', 'Secret123!');
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'slidingUser', password: 'Secret123!', rememberMe: true });
      const cookie = String(loginRes.headers['set-cookie']?.[0] || '').split(';')[0];

      // Simulate last_used_at > 2 hours ago to trigger sliding renewal
      db.prepare(
        "UPDATE auth_sessions SET last_used_at = datetime('now', '-2 hours'), expires_at = datetime('now', '+10 days') WHERE user_id = ?",
      ).run(user.id);

      const meRes = await request(app).get('/api/auth/me').set('Cookie', cookie);
      expect(meRes.status).toBe(200);
      expect(String(meRes.headers['set-cookie']?.[0] || '')).toContain('Max-Age=7776000');

      // Force expiration in the past
      db.prepare(
        "UPDATE auth_sessions SET expires_at = datetime('now', '-1 minute') WHERE user_id = ?",
      ).run(user.id);
      const expiredRes = await request(app).get('/api/auth/me').set('Cookie', cookie);
      expect(expiredRes.status).toBe(401);
    });

    it('should list active sessions and revoke individual or other sessions', async () => {
      const { user } = createUser('multiDevice', 'Secret123!');
      const cookieA = createSessionCookie(user.id);
      const cookieB = createSessionCookie(user.id);
      const cookieC = createSessionCookie(user.id);

      const listRes = await request(app).get('/api/auth/sessions').set('Cookie', cookieA);
      expect(listRes.status).toBe(200);
      expect(listRes.body.sessions).toHaveLength(3);
      expect(listRes.body.sessions.filter((s: any) => s.isCurrent)).toHaveLength(1);

      // Revoke all other sessions
      const revokeOthersRes = await request(app).delete('/api/auth/sessions').set('Cookie', cookieA);
      expect(revokeOthersRes.status).toBe(200);
      expect(revokeOthersRes.body.revoked).toBe(2);

      // Session A still works, B and C are revoked
      expect((await request(app).get('/api/auth/me').set('Cookie', cookieA)).status).toBe(200);
      expect((await request(app).get('/api/auth/me').set('Cookie', cookieB)).status).toBe(401);
      expect((await request(app).get('/api/auth/me').set('Cookie', cookieC)).status).toBe(401);

      // Revoking unknown session returns 404
      const notFoundRes = await request(app)
        .delete('/api/auth/sessions/non-existent-id')
        .set('Cookie', cookieA);
      expect(notFoundRes.status).toBe(404);

      // Revoking current session logs out and clears cookie
      const remaining = (await request(app).get('/api/auth/sessions').set('Cookie', cookieA)).body
        .sessions;
      const currentId = remaining[0].id;
      const revokeSelfRes = await request(app)
        .delete(`/api/auth/sessions/${currentId}`)
        .set('Cookie', cookieA);
      expect(revokeSelfRes.status).toBe(200);
      expect(revokeSelfRes.body.loggedOut).toBe(true);
      expect((await request(app).get('/api/auth/me').set('Cookie', cookieA)).status).toBe(401);
    });
  });

  describe('Passkey endpoints (/api/auth/passkeys)', () => {
    it('should list passkeys with valid Base64URL userId and server rpId', async () => {
      const { user } = createUser('passkeyUser');
      const cookie = createSessionCookie(user.id);

      const res = await request(app).get('/api/auth/passkeys').set('Cookie', cookie);
      expect(res.status).toBe(200);
      expect(res.body.rpId).toBeTruthy();
      expect(res.body.userId).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(res.body.credentials).toEqual([]);
    });

    it('should generate registration and login options with challenge cookie', async () => {
      const { user } = createUser('passkeyOptsUser');
      const cookie = createSessionCookie(user.id);

      const regRes = await request(app)
        .post('/api/auth/passkeys/register/options')
        .set('Cookie', cookie);
      expect(regRes.status).toBe(200);
      expect(regRes.body.challenge).toBeTruthy();
      expect(regRes.body.rp?.id).toBeTruthy();
      expect(regRes.body.authenticatorSelection?.residentKey).toBe('required');
      const regSetCookies = Array.isArray(regRes.headers['set-cookie'])
        ? regRes.headers['set-cookie'].join('; ')
        : String(regRes.headers['set-cookie'] || '');
      expect(regSetCookies).toContain('webauthn_challenge=');

      const loginOptsRes = await request(app).post('/api/auth/passkeys/login/options');
      expect(loginOptsRes.status).toBe(200);
      expect(loginOptsRes.body.challenge).toBeTruthy();
      expect(loginOptsRes.body.allowCredentials).toEqual([]);
      expect(String(loginOptsRes.headers['set-cookie']?.[0] || '')).toContain('webauthn_challenge=');
    });

    it('should return 404 when verifying an unknown passkey credential ID', async () => {
      const loginOptsRes = await request(app).post('/api/auth/passkeys/login/options');
      const challengeCookie = String(loginOptsRes.headers['set-cookie']?.[0] || '').split(';')[0];

      const verifyRes = await request(app)
        .post('/api/auth/passkeys/login/verify')
        .set('Cookie', challengeCookie)
        .send({
          credential: {
            id: 'dW5rbm93bi1jcmVkLWlk',
            rawId: 'dW5rbm93bi1jcmVkLWlk',
            type: 'public-key',
            response: {
              clientDataJSON: 'e30',
              authenticatorData: 'e30',
              signature: 'e30',
            },
          },
        });
      expect(verifyRes.status).toBe(404);
    });

    it('should rename and delete own passkey while blocking other users', async () => {
      const { user: owner } = createUser('pkOwner');
      const { user: other } = createUser('pkOther');
      const ownerCookie = createSessionCookie(owner.id);
      const otherCookie = createSessionCookie(other.id);

      const credId = 'dGVzdC1jcmVkLTE';
      db.prepare(
        `INSERT INTO auth_passkeys (id, user_id, public_key, counter, device_type, backed_up, transports_json, name)
         VALUES (?, ?, ?, 0, 'multiDevice', 1, '["internal"]', 'Google Password Manager')`,
      ).run(credId, owner.id, 'cHVibGljLWtleQ');

      // Other user cannot rename or delete
      const forbiddenRename = await request(app)
        .patch(`/api/auth/passkeys/${credId}`)
        .set('Cookie', otherCookie)
        .send({ name: 'Hacked' });
      expect(forbiddenRename.status).toBe(404);

      // Owner can rename
      const renameRes = await request(app)
        .patch(`/api/auth/passkeys/${credId}`)
        .set('Cookie', ownerCookie)
        .send({ name: 'Mon Pixel' });
      expect(renameRes.status).toBe(200);

      const listRes = await request(app).get('/api/auth/passkeys').set('Cookie', ownerCookie);
      expect(listRes.body.credentials[0].name).toBe('Mon Pixel');

      // Owner can delete
      const delRes = await request(app)
        .delete(`/api/auth/passkeys/${credId}`)
        .set('Cookie', ownerCookie);
      expect(delRes.status).toBe(200);

      const listAfter = await request(app).get('/api/auth/passkeys').set('Cookie', ownerCookie);
      expect(listAfter.body.credentials).toHaveLength(0);
    });

    it('should return 400 on invalid passkey verification payloads and missing names', async () => {
      const { user } = createUser('pkValidation');
      const cookie = createSessionCookie(user.id);

      const badReg = await request(app)
        .post('/api/auth/passkeys/register/verify')
        .set('Cookie', cookie)
        .send({});
      expect(badReg.status).toBe(400);

      const missingChallengeReg = await request(app)
        .post('/api/auth/passkeys/register/verify')
        .set('Cookie', cookie)
        .send({ credential: { id: 'dGVzdC1pZA' } });
      expect(missingChallengeReg.status).toBe(400);

      const badLogin = await request(app).post('/api/auth/passkeys/login/verify').send({});
      expect(badLogin.status).toBe(400);

      const missingChallengeLogin = await request(app)
        .post('/api/auth/passkeys/login/verify')
        .send({ credential: { id: 'dGVzdC1pZA' } });
      expect(missingChallengeLogin.status).toBe(400);

      const badRename = await request(app)
        .patch('/api/auth/passkeys/dGVzdC1pZA')
        .set('Cookie', cookie)
        .send({ name: '   ' });
      expect(badRename.status).toBe(400);

      const badDelete = await request(app)
        .delete('/api/auth/passkeys/bm90LWZvdW5k')
        .set('Cookie', cookie);
      expect(badDelete.status).toBe(404);
    });

    it('should rate limit passkey login endpoints after repeated requests', async () => {
      for (let i = 0; i < 30; i += 1) {
        const res = await request(app).post('/api/auth/passkeys/login/options');
        expect(res.status).toBe(200);
      }
      const blocked = await request(app).post('/api/auth/passkeys/login/options');
      expect(blocked.status).toBe(429);
    });
  });
});


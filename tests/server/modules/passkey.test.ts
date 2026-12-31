import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { db, initDB, resetDatabase } from '../../../server/modules/db';
import { createUser } from '../../../server/modules/user';

const verifyRegistrationResponseMock = vi.fn();
const verifyAuthenticationResponseMock = vi.fn();

vi.mock('@simplewebauthn/server', async () => {
  const actual = await vi.importActual<typeof import('@simplewebauthn/server')>(
    '@simplewebauthn/server',
  );
  return {
    ...actual,
    verifyRegistrationResponse: (...args: any[]) => verifyRegistrationResponseMock(...args),
    verifyAuthenticationResponse: (...args: any[]) => verifyAuthenticationResponseMock(...args),
  };
});

import {
  clearPasskeyChallenges,
  deleteUserPasskey,
  detectWebAuthnFromRequest,
  finishPasskeyAuthentication,
  finishPasskeyRegistration,
  getPasskeyUserId,
  getPendingChallengeCount,
  getUserPasskeys,
  PasskeyChallengeError,
  PasskeyNotFoundError,
  renameUserPasskey,
  resolveWebAuthnContext,
  startPasskeyAuthentication,
  startPasskeyRegistration,
  validateWebAuthnConfigInput,
} from '../../../server/modules/passkey';
import { updateGlobalConfig } from '../../../server/modules/setting';

function makeReq(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    hostname: 'localhost',
    secure: false,
    ...overrides,
  } as unknown as Request;
}

describe('passkey module', () => {
  const originalRpId = process.env.WEBAUTHN_RP_ID;
  const originalOrigin = process.env.WEBAUTHN_ORIGIN;

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    clearPasskeyChallenges();
    verifyRegistrationResponseMock.mockReset();
    verifyAuthenticationResponseMock.mockReset();
    delete process.env.WEBAUTHN_RP_ID;
    delete process.env.WEBAUTHN_ORIGIN;
  });

  afterEach(() => {
    if (originalRpId === undefined) delete process.env.WEBAUTHN_RP_ID;
    else process.env.WEBAUTHN_RP_ID = originalRpId;
    if (originalOrigin === undefined) delete process.env.WEBAUTHN_ORIGIN;
    else process.env.WEBAUTHN_ORIGIN = originalOrigin;
  });

  describe('resolveWebAuthnContext', () => {
    it('should resolve rpId and origin from Origin header', () => {
      const ctx = resolveWebAuthnContext(
        makeReq({ headers: { origin: 'https://seedflix.example.com:8443' } }),
      );
      expect(ctx.rpId).toBe('seedflix.example.com');
      expect(ctx.expectedOrigin).toBe('https://seedflix.example.com:8443');
      expect(ctx.rpName).toBe('SeedFlix');
    });

    it('should fall back to x-forwarded-host and x-forwarded-proto when Origin is missing or invalid', () => {
      const ctx = resolveWebAuthnContext(
        makeReq({
          headers: {
            origin: 'not-a-valid-url',
            'x-forwarded-host': 'media.example.org, proxy.local',
            'x-forwarded-proto': 'https, http',
          },
        }),
      );
      expect(ctx.rpId).toBe('media.example.org');
      expect(ctx.expectedOrigin).toBe('https://media.example.org');
    });

    it('should use WEBAUTHN_RP_ID and WEBAUTHN_ORIGIN env overrides when configured', () => {
      process.env.WEBAUTHN_RP_ID = 'example.com';
      process.env.WEBAUTHN_ORIGIN = 'https://a.example.com, https://b.example.com';

      const ctx = resolveWebAuthnContext(makeReq());
      expect(ctx.rpId).toBe('example.com');
      expect(ctx.expectedOrigin).toEqual(['https://a.example.com', 'https://b.example.com']);

      process.env.WEBAUTHN_ORIGIN = 'https://single.example.com';
      expect(resolveWebAuthnContext(makeReq()).expectedOrigin).toBe('https://single.example.com');
    });

    it('should ignore forged Origin header that does not match Host header', () => {
      const detected = detectWebAuthnFromRequest(
        makeReq({
          headers: {
            host: 'seedflix.mydomain.fr',
            origin: 'https://evil.attacker.com',
            'x-forwarded-proto': 'https',
          },
        }),
      );
      expect(detected.rpId).toBe('seedflix.mydomain.fr');
      expect(detected.origin).toBe('https://seedflix.mydomain.fr');
    });

    it('should prioritize admin GlobalConfig overrides over env and request detection', () => {
      process.env.WEBAUTHN_RP_ID = 'env.example.com';
      process.env.WEBAUTHN_ORIGIN = 'https://env.example.com';
      updateGlobalConfig({
        webauthnRpId: 'admin.example.com',
        webauthnOrigin: 'https://admin.example.com',
      });

      const ctx = resolveWebAuthnContext(makeReq({ headers: { host: 'local.test' } }));
      expect(ctx.rpId).toBe('admin.example.com');
      expect(ctx.expectedOrigin).toBe('https://admin.example.com');
    });

    it('should validate WebAuthn admin configuration inputs', () => {
      expect(validateWebAuthnConfigInput('', '')).toEqual({
        webauthnRpId: null,
        webauthnOrigin: null,
      });
      expect(
        validateWebAuthnConfigInput('SeedFlix.Example.com', 'https://seedflix.example.com/path'),
      ).toEqual({
        webauthnRpId: 'seedflix.example.com',
        webauthnOrigin: 'https://seedflix.example.com',
      });
      expect(() => validateWebAuthnConfigInput('https://bad-rpid.com', '')).toThrow();
      expect(() => validateWebAuthnConfigInput('', 'not-a-url')).toThrow();
      expect(() => validateWebAuthnConfigInput('', 'ftp://invalid-proto.com')).toThrow();
    });
  });

  describe('Registration & Authentication flow', () => {
    it('should complete registration with AAGUID name, then authenticate and update counter', async () => {
      const { user } = createUser('alice');
      expect(getPasskeyUserId(user.id)).toMatch(/^[A-Za-z0-9_-]+$/);

      const req = makeReq({
        headers: {
          origin: 'http://localhost:5173',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/135.0',
        },
      });

      const { challengeId, options } = await startPasskeyRegistration(req, user);
      expect(options.challenge).toBeTruthy();

      verifyRegistrationResponseMock.mockResolvedValueOnce({
        verified: true,
        registrationInfo: {
          fmt: 'none',
          aaguid: 'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4', // Google Password Manager
          credential: {
            id: 'dGVzdC1jcmVkLWdwbQ',
            publicKey: new Uint8Array([1, 2, 3, 4]),
            counter: 1,
            transports: ['internal', 'hybrid'],
          },
          credentialType: 'public-key',
          attestationObject: new Uint8Array(),
          userVerified: true,
          credentialDeviceType: 'multiDevice',
          credentialBackedUp: true,
          origin: 'http://localhost:5173',
        },
      });

      const saved = await finishPasskeyRegistration(req, user, challengeId, { id: 'dGVzdC1jcmVkLWdwbQ' } as any);
      expect(saved.id).toBe('dGVzdC1jcmVkLWdwbQ');
      expect(saved.name).toBe('Google Password Manager');
      expect(saved.backedUp).toBe(true);
      expect(saved.transports).toEqual(['internal', 'hybrid']);
      expect(getUserPasskeys(user.id)).toHaveLength(1);

      // Rename & reject empty rename
      expect(renameUserPasskey(user.id, saved.id, '   ')).toBe(false);
      expect(renameUserPasskey(user.id, saved.id, 'Pixel 9 Pro')).toBe(true);
      expect(getUserPasskeys(user.id)[0].name).toBe('Pixel 9 Pro');

      // Authenticate
      const authStart = await startPasskeyAuthentication(req);
      verifyAuthenticationResponseMock.mockResolvedValueOnce({
        verified: true,
        authenticationInfo: {
          credentialID: saved.id,
          newCounter: 2,
          userVerified: true,
          credentialDeviceType: 'multiDevice',
          credentialBackedUp: true,
          origin: 'http://localhost:5173',
          rpID: 'localhost',
        },
      });

      const authResult = await finishPasskeyAuthentication(authStart.challengeId, {
        id: saved.id,
      } as any);
      expect(authResult.userId).toBe(user.id);
      expect(authResult.credentialId).toBe(saved.id);

      const updatedRow = db
        .prepare('SELECT counter, last_used_at FROM auth_passkeys WHERE id = ?')
        .get(saved.id) as any;
      expect(updatedRow.counter).toBe(2);
      expect(updatedRow.last_used_at).toBeTruthy();

      // Delete
      expect(deleteUserPasskey(user.id, saved.id)).toBe(true);
      expect(getUserPasskeys(user.id)).toHaveLength(0);
    });

    it('should derive fallback device name from User-Agent when AAGUID is zeroed', async () => {
      const { user } = createUser('bob');
      const cases = [
        { ua: 'iPhone OS 18', expected: 'iPhone', id: 'Y3JlZC1pcGhvbmU' },
        { ua: 'iPad CPU OS', expected: 'iPad', id: 'Y3JlZC1pcGFk' },
        { ua: 'Android 15', expected: 'Android', id: 'Y3JlZC1hbmRyb2lk' },
        { ua: 'Macintosh; Intel Mac OS X', expected: 'Mac', id: 'Y3JlZC1tYWM' },
        { ua: 'Windows NT 10.0', expected: 'Windows', id: 'Y3JlZC13aW4' },
        { ua: 'X11; Linux x86_64', expected: 'Linux', id: 'Y3JlZC1saW51eA' },
        { ua: '', expected: 'Passkey', id: 'Y3JlZC1kZWZhdWx0' },
      ];

      for (const tc of cases) {
        const req = makeReq({ headers: { origin: 'http://localhost:5173', 'user-agent': tc.ua } });
        const { challengeId } = await startPasskeyRegistration(req, user);
        verifyRegistrationResponseMock.mockResolvedValueOnce({
          verified: true,
          registrationInfo: {
            fmt: 'none',
            aaguid: '00000000-0000-0000-0000-000000000000',
            credential: { id: tc.id, publicKey: new Uint8Array([9]), counter: 0 },
            credentialType: 'public-key',
            attestationObject: new Uint8Array(),
            userVerified: false,
            credentialDeviceType: 'singleDevice',
            credentialBackedUp: false,
            origin: 'http://localhost:5173',
          },
        });
        const saved = await finishPasskeyRegistration(req, user, challengeId, { id: tc.id } as any);
        expect(saved.name).toBe(tc.expected);
        expect(saved.aaguid).toBeNull();
      }
    });

    it('should throw appropriate errors on missing challenge, failed verification, or unknown credential', async () => {
      const { user } = createUser('charlie');
      const req = makeReq({ headers: { origin: 'http://localhost:5173' } });

      await expect(
        finishPasskeyRegistration(req, user, undefined, { id: 'abc' } as any),
      ).rejects.toThrow(PasskeyChallengeError);

      await expect(
        finishPasskeyRegistration(req, user, 'unknown-challenge', { id: 'abc' } as any),
      ).rejects.toThrow(PasskeyChallengeError);

      const { challengeId } = await startPasskeyRegistration(req, user);
      verifyRegistrationResponseMock.mockResolvedValueOnce({ verified: false });
      await expect(
        finishPasskeyRegistration(req, user, challengeId, { id: 'abc' } as any),
      ).rejects.toThrow('Passkey registration verification failed');

      await expect(
        finishPasskeyAuthentication(undefined, { id: 'abc' } as any),
      ).rejects.toThrow(PasskeyChallengeError);

      const authStart = await startPasskeyAuthentication(req);
      expect(getPendingChallengeCount()).toBeGreaterThanOrEqual(1);
      await expect(
        finishPasskeyAuthentication(authStart.challengeId, { id: 'bm90LWZvdW5k' } as any),
      ).rejects.toThrow(PasskeyNotFoundError);
    });
  });
});

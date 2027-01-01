import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  getDefaultSupportedAlgorithmIDs,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { User } from '../../common/user';
import { db } from './db';
import { readGlobalConfig } from './setting';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MAX_PENDING_CHALLENGES = 1000;
const ZERO_AAGUID = '00000000-0000-0000-0000-000000000000';

// Well-known passkey provider AAGUIDs for UX hinting only (never for security decisions)
const KNOWN_AAGUID_NAMES: Record<string, string> = {
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'adce0002-35bc-c60a-648b-0b25f1f05503': 'Chrome on Mac',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello',
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'iCloud Keychain',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'iCloud Keychain',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
  '531126d6-e717-415c-9320-3d9aa6981239': 'Dashlane',
  'de503f9c-21a4-4f76-b4b7-558eb55c6f89': 'Proton Pass',
  'fdb141b2-5d84-443e-8a35-4698c205a502': 'KeePassXC',
};

interface PendingChallenge {
  challenge: string;
  rpId: string;
  expectedOrigin: string | string[];
  expectedUserVerification: 'preferred' | 'required' | 'discouraged';
  userId?: number;
  expiresAt: number;
}

export interface StoredPasskeySummary {
  id: string;
  name: string;
  aaguid: string | null;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

interface StoredPasskeyRow {
  id: string;
  user_id: number;
  public_key: string;
  counter: number;
  device_type: string;
  backed_up: number;
  transports_json: string;
  aaguid: string | null;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export class PasskeyNotFoundError extends Error {
  constructor(message = 'Passkey not found') {
    super(message);
    this.name = 'PasskeyNotFoundError';
  }
}

export class PasskeyChallengeError extends Error {
  constructor(message = 'Invalid or expired passkey challenge') {
    super(message);
    this.name = 'PasskeyChallengeError';
  }
}

const pendingChallenges = new Map<string, PendingChallenge>();

function pruneExpiredChallenges(now = Date.now()): void {
  for (const [key, value] of pendingChallenges.entries()) {
    if (value.expiresAt <= now) {
      pendingChallenges.delete(key);
    }
  }
}

export function clearPasskeyChallenges(): void {
  pendingChallenges.clear();
}

export function getPendingChallengeCount(): number {
  return pendingChallenges.size;
}

function storePendingChallenge(challengeId: string, entry: PendingChallenge): void {
  pruneExpiredChallenges();
  while (pendingChallenges.size >= MAX_PENDING_CHALLENGES) {
    const oldestKey = pendingChallenges.keys().next().value;
    if (!oldestKey) break;
    pendingChallenges.delete(oldestKey);
  }
  pendingChallenges.set(challengeId, entry);
}

export function getPasskeyUserId(userId: number): string {
  return Buffer.from(`seedflix-user-${userId}`, 'utf8').toString('base64url');
}

function getPasskeyUserIdBytes(userId: number): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(`seedflix-user-${userId}`, 'utf8');
  const bytes = new Uint8Array(new ArrayBuffer(buf.length));
  bytes.set(buf);
  return bytes;
}

function parseOriginHeader(originHeader: unknown): URL | null {
  if (typeof originHeader !== 'string' || !originHeader.trim()) return null;
  try {
    return new URL(originHeader.trim());
  } catch {
    return null;
  }
}

function getHeaderFirstValue(value: unknown): string {
  return typeof value === 'string' ? value.split(',')[0].trim() : '';
}

function parseOriginList(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function validateWebAuthnConfigInput(
  rpIdInput: unknown,
  originInput: unknown,
): { webauthnRpId: string | null; webauthnOrigin: string | null } {
  const rpId = typeof rpIdInput === 'string' ? rpIdInput.trim().toLowerCase() : '';
  if (
    rpId &&
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(rpId)
  ) {
    throw new Error('RP ID invalide (nom de domaine uniquement, sans protocole ni port).');
  }

  const originRaw = typeof originInput === 'string' ? originInput.trim() : '';
  const origins = parseOriginList(originRaw);
  const normalizedOrigins: string[] = [];
  for (const item of origins) {
    let parsed: URL;
    try {
      parsed = new URL(item);
    } catch {
      throw new Error(`Origine WebAuthn invalide : ${item}`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Protocole non supporté pour l'origine : ${item}`);
    }
    normalizedOrigins.push(parsed.origin);
  }

  return {
    webauthnRpId: rpId || null,
    webauthnOrigin: normalizedOrigins.length > 0 ? normalizedOrigins.join(', ') : null,
  };
}

export function detectWebAuthnFromRequest(req: Request): {
  rpId: string;
  origin: string;
} {
  const parsedOrigin = parseOriginHeader(req.headers.origin);
  const forwardedHost = getHeaderFirstValue(req.headers['x-forwarded-host']);
  const hostHeader =
    forwardedHost || (typeof req.headers.host === 'string' ? req.headers.host : '');
  const hostnameFromHost = hostHeader
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();

  // Only trust client Origin header if its hostname matches the server's actual Host (or when Host is absent in unit tests)
  const originMatchesHost = Boolean(
    parsedOrigin && (!hostnameFromHost || parsedOrigin.hostname.toLowerCase() === hostnameFromHost),
  );

  const rpId =
    (originMatchesHost ? parsedOrigin?.hostname : '') ||
    hostnameFromHost ||
    req.hostname ||
    'localhost';

  if (originMatchesHost && parsedOrigin) {
    return { rpId, origin: parsedOrigin.origin };
  }

  const forwardedProto = getHeaderFirstValue(req.headers['x-forwarded-proto']);
  const proto = forwardedProto || (req.secure ? 'https' : 'http');
  return {
    rpId,
    origin: `${proto}://${hostHeader || rpId}`,
  };
}

export function resolveWebAuthnContext(req: Request): {
  rpId: string;
  rpName: string;
  expectedOrigin: string | string[];
} {
  const globalConfig = readGlobalConfig();
  const detected = detectWebAuthnFromRequest(req);

  const rpId = globalConfig.webauthnRpId || process.env.WEBAUTHN_RP_ID?.trim() || detected.rpId;
  const configuredOrigins = parseOriginList(
    globalConfig.webauthnOrigin || process.env.WEBAUTHN_ORIGIN,
  );

  let expectedOrigin: string | string[] = detected.origin;
  if (configuredOrigins.length === 1) {
    expectedOrigin = configuredOrigins[0];
  } else if (configuredOrigins.length > 1) {
    expectedOrigin = configuredOrigins;
  }

  return {
    rpId,
    rpName: 'SeedFlix',
    expectedOrigin,
  };
}

function parseTransports(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function formatPasskeyRow(row: StoredPasskeyRow): StoredPasskeySummary {
  return {
    id: row.id,
    name: row.name,
    aaguid: row.aaguid || null,
    deviceType: row.device_type,
    backedUp: Boolean(row.backed_up),
    transports: parseTransports(row.transports_json),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || null,
  };
}

function deriveDefaultPasskeyName(
  aaguid: string | undefined,
  userAgent: string | undefined,
): string {
  if (aaguid && aaguid !== ZERO_AAGUID) {
    const known = KNOWN_AAGUID_NAMES[aaguid.toLowerCase()];
    if (known) return known;
  }

  const ua = (userAgent || '').toLowerCase();
  if (ua.includes('iphone')) return 'iPhone';
  if (ua.includes('ipad')) return 'iPad';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'Mac';
  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('linux')) return 'Linux';
  return 'Passkey';
}

export function getUserPasskeys(userId: number): StoredPasskeySummary[] {
  const rows = db
    .prepare(
      `SELECT id, user_id, public_key, counter, device_type, backed_up, transports_json, aaguid, name, created_at, last_used_at
       FROM auth_passkeys
       WHERE user_id = ?
       ORDER BY created_at DESC`,
    )
    .all(userId) as unknown as StoredPasskeyRow[];

  return rows.map(formatPasskeyRow);
}

export function renameUserPasskey(userId: number, credentialId: string, name: string): boolean {
  const trimmed = name.trim().slice(0, 80);
  if (!trimmed) return false;
  const info = db
    .prepare('UPDATE auth_passkeys SET name = ? WHERE id = ? AND user_id = ?')
    .run(trimmed, credentialId, userId);
  return Number(info.changes) > 0;
}

export function deleteUserPasskey(userId: number, credentialId: string): boolean {
  const info = db
    .prepare('DELETE FROM auth_passkeys WHERE id = ? AND user_id = ?')
    .run(credentialId, userId);
  return Number(info.changes) > 0;
}

export async function startPasskeyRegistration(req: Request, user: User) {
  pruneExpiredChallenges();
  const { rpId, rpName, expectedOrigin } = resolveWebAuthnContext(req);
  const existing = getUserPasskeys(user.id);
  const supportedAlgorithmIDs = getDefaultSupportedAlgorithmIDs();

  const options = await generateRegistrationOptions({
    rpName,
    rpID: rpId,
    userID: getPasskeyUserIdBytes(user.id),
    userName: user.username,
    userDisplayName: user.username,
    attestationType: 'none',
    excludeCredentials: existing.map((cred) => ({
      id: cred.id,
      transports: cred.transports,
    })),
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'preferred',
    },
    supportedAlgorithmIDs,
  });

  const challengeId = randomBytes(16).toString('hex');
  storePendingChallenge(challengeId, {
    challenge: options.challenge,
    rpId,
    expectedOrigin,
    expectedUserVerification: 'preferred',
    userId: user.id,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  });

  return { challengeId, options };
}

export async function finishPasskeyRegistration(
  req: Request,
  user: User,
  challengeId: string | undefined,
  response: RegistrationResponseJSON,
  customName?: string,
): Promise<StoredPasskeySummary> {
  pruneExpiredChallenges();
  if (!challengeId) {
    throw new PasskeyChallengeError();
  }
  const pending = pendingChallenges.get(challengeId);
  pendingChallenges.delete(challengeId);

  if (pending?.userId !== user.id || pending.expiresAt <= Date.now()) {
    throw new PasskeyChallengeError();
  }

  const supportedAlgorithmIDs = getDefaultSupportedAlgorithmIDs();
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: pending.expectedOrigin,
    expectedRPID: pending.rpId,
    requireUserPresence: true,
    requireUserVerification: pending.expectedUserVerification === 'required',
    supportedAlgorithmIDs,
  });

  if (!verification.verified || !verification.registrationInfo) {
    throw new Error('Passkey registration verification failed');
  }

  const { credential, credentialDeviceType, credentialBackedUp, aaguid } =
    verification.registrationInfo;

  const normalizedAaguid = aaguid && aaguid !== ZERO_AAGUID ? aaguid : null;
  const trimmedName = typeof customName === 'string' ? customName.trim().slice(0, 80) : '';
  const name =
    trimmedName ||
    deriveDefaultPasskeyName(
      aaguid,
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    );

  const publicKeyBase64Url = Buffer.from(credential.publicKey).toString('base64url');
  const transports = Array.isArray(credential.transports) ? credential.transports : [];

  db.prepare(
    `INSERT INTO auth_passkeys (id, user_id, public_key, counter, device_type, backed_up, transports_json, aaguid, name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    credential.id,
    user.id,
    publicKeyBase64Url,
    credential.counter,
    credentialDeviceType,
    credentialBackedUp ? 1 : 0,
    JSON.stringify(transports),
    normalizedAaguid,
    name,
  );

  const saved = db
    .prepare(
      `SELECT id, user_id, public_key, counter, device_type, backed_up, transports_json, aaguid, name, created_at, last_used_at
       FROM auth_passkeys
       WHERE id = ?`,
    )
    .get(credential.id) as unknown as StoredPasskeyRow;

  return formatPasskeyRow(saved);
}

export async function startPasskeyAuthentication(req: Request) {
  pruneExpiredChallenges();
  const { rpId, expectedOrigin } = resolveWebAuthnContext(req);

  const options = await generateAuthenticationOptions({
    rpID: rpId,
    allowCredentials: [],
    userVerification: 'preferred',
  });

  const challengeId = randomBytes(16).toString('hex');
  storePendingChallenge(challengeId, {
    challenge: options.challenge,
    rpId,
    expectedOrigin,
    expectedUserVerification: 'preferred',
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  });

  return { challengeId, options };
}

export async function finishPasskeyAuthentication(
  challengeId: string | undefined,
  response: AuthenticationResponseJSON,
): Promise<{ userId: number; credentialId: string }> {
  pruneExpiredChallenges();
  if (!challengeId) {
    throw new PasskeyChallengeError();
  }
  const pending = pendingChallenges.get(challengeId);
  pendingChallenges.delete(challengeId);

  if (!pending || pending.expiresAt <= Date.now()) {
    throw new PasskeyChallengeError();
  }

  const row = db
    .prepare(
      `SELECT id, user_id, public_key, counter, device_type, backed_up, transports_json, aaguid, name, created_at, last_used_at
       FROM auth_passkeys
       WHERE id = ?`,
    )
    .get(response.id) as unknown as StoredPasskeyRow | undefined;

  if (!row) {
    throw new PasskeyNotFoundError();
  }

  const publicKeyBuf = Buffer.from(row.public_key, 'base64url');
  const publicKeyBytes = new Uint8Array(new ArrayBuffer(publicKeyBuf.length));
  publicKeyBytes.set(publicKeyBuf);

  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: pending.expectedOrigin,
    expectedRPID: pending.rpId,
    requireUserVerification: pending.expectedUserVerification === 'required',
    credential: {
      id: row.id,
      publicKey: publicKeyBytes,
      counter: Number(row.counter) || 0,
      transports: parseTransports(row.transports_json),
    },
  });

  if (!verification.verified) {
    throw new Error('Passkey authentication verification failed');
  }

  db.prepare(
    `UPDATE auth_passkeys
     SET counter = ?, device_type = ?, backed_up = ?, last_used_at = datetime('now')
     WHERE id = ?`,
  ).run(
    verification.authenticationInfo.newCounter,
    verification.authenticationInfo.credentialDeviceType,
    verification.authenticationInfo.credentialBackedUp ? 1 : 0,
    row.id,
  );

  return {
    userId: Number(row.user_id),
    credentialId: row.id,
  };
}

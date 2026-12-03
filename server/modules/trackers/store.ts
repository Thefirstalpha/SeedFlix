import type { TrackerProviderId, TrackerWatchedMap } from '../../../common/trackers';
import { decryptSecret, encryptSecret } from '../crypto';
import { readStore, runInTransaction } from '../db';
import type { StoredTrackerAccount, TrackerCredentials } from './types';

const ACCOUNTS_NAMESPACE = 'tracker_accounts';
const WATCHED_NAMESPACE = 'tracker_watched';

const ENV_CREDENTIALS_MAP: Record<
  TrackerProviderId,
  { clientIdEnv: string; clientSecretEnv: string }
> = {
  trakt: { clientIdEnv: 'TRAKT_CLIENT_ID', clientSecretEnv: 'TRAKT_CLIENT_SECRET' },
  simkl: { clientIdEnv: 'SIMKL_CLIENT_ID', clientSecretEnv: 'SIMKL_CLIENT_SECRET' },
  betaseries: {
    clientIdEnv: 'BETASERIES_CLIENT_ID',
    clientSecretEnv: 'BETASERIES_CLIENT_SECRET',
  },
  refract: {
    clientIdEnv: 'REFRACT_CLIENT_ID',
    clientSecretEnv: 'REFRACT_CLIENT_SECRET',
  },
};

function decryptAccount(
  raw: Partial<StoredTrackerAccount> | undefined,
  provider: TrackerProviderId,
): StoredTrackerAccount {
  return {
    provider,
    clientId: decryptSecret(raw?.clientId) || null,
    clientSecret: decryptSecret(raw?.clientSecret) || null,
    accessToken: decryptSecret(raw?.accessToken) || null,
    refreshToken: decryptSecret(raw?.refreshToken) || null,
    expiresAt: typeof raw?.expiresAt === 'number' ? raw.expiresAt : null,
    username: typeof raw?.username === 'string' ? raw.username : null,
    lastSyncedAt: typeof raw?.lastSyncedAt === 'string' ? raw.lastSyncedAt : null,
  };
}

function encryptAccount(account: StoredTrackerAccount): StoredTrackerAccount {
  return {
    provider: account.provider,
    clientId: encryptSecret(account.clientId) || null,
    clientSecret: encryptSecret(account.clientSecret) || null,
    accessToken: encryptSecret(account.accessToken) || null,
    refreshToken: encryptSecret(account.refreshToken) || null,
    expiresAt: account.expiresAt ?? null,
    username: account.username ?? null,
    lastSyncedAt: account.lastSyncedAt ?? null,
  };
}

export function getTrackerAccount(
  userId: number,
  provider: TrackerProviderId,
): StoredTrackerAccount {
  const store = readStore(ACCOUNTS_NAMESPACE, userId) || {};
  return decryptAccount(store[provider] as Partial<StoredTrackerAccount> | undefined, provider);
}

export function saveTrackerAccount(
  userId: number,
  provider: TrackerProviderId,
  patch: Partial<StoredTrackerAccount>,
): StoredTrackerAccount {
  return runInTransaction(({ writeStore }) => {
    const store = readStore(ACCOUNTS_NAMESPACE, userId) || {};
    const current = decryptAccount(
      store[provider] as Partial<StoredTrackerAccount> | undefined,
      provider,
    );
    const next: StoredTrackerAccount = {
      ...current,
      ...patch,
      provider,
    };
    store[provider] = encryptAccount(next);
    writeStore(ACCOUNTS_NAMESPACE, userId, store);
    return next;
  });
}

export function disconnectTrackerAccount(userId: number, provider: TrackerProviderId): void {
  saveTrackerAccount(userId, provider, {
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    username: null,
    lastSyncedAt: null,
  });
}

export function resolveCredentials(
  account: StoredTrackerAccount,
  provider: TrackerProviderId,
): TrackerCredentials | null {
  const envKeys = ENV_CREDENTIALS_MAP[provider];
  const clientId = account.clientId || process.env[envKeys.clientIdEnv] || '';
  const clientSecret = account.clientSecret || process.env[envKeys.clientSecretEnv] || '';
  if (!clientId.trim()) {
    return null;
  }
  return {
    clientId: clientId.trim(),
    clientSecret: clientSecret.trim() || undefined,
  };
}

export function getCachedWatched(userId: number): TrackerWatchedMap {
  const store = readStore(WATCHED_NAMESPACE, userId);
  const movies = Array.isArray(store?.movies)
    ? store.movies.map(Number).filter((id: number) => Number.isFinite(id))
    : [];
  const series = Array.isArray(store?.series)
    ? store.series.map(Number).filter((id: number) => Number.isFinite(id))
    : [];
  return {
    movies,
    series,
    updatedAt: typeof store?.updatedAt === 'string' ? store.updatedAt : undefined,
  };
}

export function saveCachedWatched(userId: number, watched: TrackerWatchedMap): TrackerWatchedMap {
  const normalized: TrackerWatchedMap = {
    movies: Array.from(new Set(watched.movies)),
    series: Array.from(new Set(watched.series)),
    updatedAt: new Date().toISOString(),
  };
  runInTransaction(({ writeStore }) => {
    writeStore(WATCHED_NAMESPACE, userId, normalized);
  });
  return normalized;
}

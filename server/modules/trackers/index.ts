import type {
  TrackerAccountStatus,
  TrackerDeviceAuthResponse,
  TrackerDevicePollResponse,
  TrackerImportResult,
  TrackerProviderId,
  TrackerWatchedMap,
  TrackerWatchlistItem,
} from '../../../common/trackers';
import { cacheStore } from '../../cache';
import { ErrorCode } from '../errors';
import { buildDetailsRequest, proxyTmdb, TmdbType } from '../tmdb';
import { addToWishlist, getWishlist } from '../wishlist';
import { betaseriesProvider } from './betaseries';
import { refractProvider } from './refract';
import { simklProvider } from './simkl';
import {
  disconnectTrackerAccount,
  getCachedWatched,
  getTrackerAccount,
  resolveCredentials,
  saveCachedWatched,
  saveTrackerAccount,
} from './store';
import { traktProvider } from './trakt';
import type { TrackerCredentials, TrackerProvider, TrackerRawWatchlistEntry } from './types';
import { asString } from './types';

export const TRACKER_PROVIDERS: Record<TrackerProviderId, TrackerProvider> = {
  trakt: traktProvider,
  simkl: simklProvider,
  betaseries: betaseriesProvider,
  refract: refractProvider,
};

export const TRACKER_PROVIDER_IDS: TrackerProviderId[] = [
  'trakt',
  'simkl',
  'betaseries',
  'refract',
];

const WATCHLIST_CACHE_TTL_MS = 2 * 60 * 1000;
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_FALLBACK_POSTER = '/placeholder.svg';

export function isValidTrackerProvider(value: string): value is TrackerProviderId {
  return value === 'trakt' || value === 'simkl' || value === 'betaseries' || value === 'refract';
}

export function getProviderOrThrow(provider: string): TrackerProvider {
  if (!isValidTrackerProvider(provider)) {
    throw new ErrorCode(`Unsupported tracker provider: ${provider}`);
  }
  return TRACKER_PROVIDERS[provider];
}

async function getValidAccessToken(
  userId: number,
  providerId: TrackerProviderId,
): Promise<{ credentials: TrackerCredentials; accessToken: string }> {
  const provider = TRACKER_PROVIDERS[providerId];
  const account = getTrackerAccount(userId, providerId);
  const credentials = resolveCredentials(account, providerId);
  if (!account.accessToken) {
    throw new ErrorCode(`${provider.name} account is not connected`);
  }
  if (!credentials && providerId !== 'refract') {
    throw new ErrorCode(`API credentials not configured for ${provider.name}`);
  }
  const effectiveCredentials: TrackerCredentials = credentials || { clientId: '' };

  const isExpired =
    typeof account.expiresAt === 'number' && Date.now() >= account.expiresAt - 60_000;

  if (isExpired && account.refreshToken && provider.refreshAccessToken && credentials) {
    const refreshed = await provider.refreshAccessToken(credentials, account.refreshToken);
    if (refreshed?.status === 'authorized' && refreshed.accessToken) {
      saveTrackerAccount(userId, providerId, {
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken ?? account.refreshToken,
        expiresAt: refreshed.expiresIn ? Date.now() + refreshed.expiresIn * 1000 : null,
      });
      return { credentials: effectiveCredentials, accessToken: refreshed.accessToken };
    }
  }

  return { credentials: effectiveCredentials, accessToken: account.accessToken };
}

export async function connectWithPersonalToken(
  userId: number,
  providerId: TrackerProviderId,
  token: string,
): Promise<{ username: string | null }> {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new ErrorCode('API token is required');
  }
  const provider = TRACKER_PROVIDERS[providerId];
  const account = getTrackerAccount(userId, providerId);
  const credentials = resolveCredentials(account, providerId) || { clientId: '' };

  const username = await provider.fetchUsername(credentials, trimmed);
  if (username === null) {
    throw new ErrorCode(`Invalid ${provider.name} personal token`);
  }

  saveTrackerAccount(userId, providerId, {
    accessToken: trimmed,
    refreshToken: null,
    expiresAt: null,
    username,
    lastSyncedAt: new Date().toISOString(),
  });

  return { username };
}

export function getTrackerStatuses(userId: number): TrackerAccountStatus[] {
  return TRACKER_PROVIDER_IDS.map((providerId) => {
    const provider = TRACKER_PROVIDERS[providerId];
    const account = getTrackerAccount(userId, providerId);
    const credentials = resolveCredentials(account, providerId);
    const hasSecretIfNeeded = !provider.requiresClientSecret || Boolean(credentials?.clientSecret);

    return {
      provider: providerId,
      name: provider.name,
      connected: Boolean(account.accessToken),
      configured: Boolean(credentials?.clientId && hasSecretIfNeeded),
      username: account.username ?? null,
      lastSyncedAt: account.lastSyncedAt ?? null,
    };
  });
}

export function saveProviderCredentials(
  userId: number,
  providerId: TrackerProviderId,
  clientId: string,
  clientSecret?: string,
): void {
  const trimmedId = clientId.trim();
  const trimmedSecret = clientSecret?.trim();
  if (!trimmedId) {
    throw new ErrorCode('Client ID is required');
  }
  const provider = TRACKER_PROVIDERS[providerId];
  if (provider.requiresClientSecret && !trimmedSecret) {
    throw new ErrorCode('Client Secret is required');
  }

  saveTrackerAccount(userId, providerId, {
    clientId: trimmedId,
    clientSecret: trimmedSecret || null,
  });
}

export async function startProviderDeviceAuth(
  userId: number,
  providerId: TrackerProviderId,
): Promise<TrackerDeviceAuthResponse> {
  const provider = TRACKER_PROVIDERS[providerId];
  const account = getTrackerAccount(userId, providerId);
  const credentials = resolveCredentials(account, providerId);

  if (!credentials?.clientId) {
    throw new ErrorCode(`Client ID missing for ${provider.name}`);
  }
  if (provider.requiresClientSecret && !credentials.clientSecret) {
    throw new ErrorCode(`Client Secret missing for ${provider.name}`);
  }

  return provider.startDeviceAuth(credentials);
}

export async function pollProviderDeviceAuth(
  userId: number,
  providerId: TrackerProviderId,
  deviceCode: string,
): Promise<TrackerDevicePollResponse> {
  const provider = TRACKER_PROVIDERS[providerId];
  const account = getTrackerAccount(userId, providerId);
  const credentials = resolveCredentials(account, providerId);

  if (!credentials?.clientId) {
    throw new ErrorCode(`Client ID missing for ${provider.name}`);
  }

  const result = await provider.pollDeviceToken(credentials, deviceCode);
  if (result.status !== 'authorized' || !result.accessToken) {
    return { status: result.status };
  }

  const username = await provider.fetchUsername(credentials, result.accessToken).catch(() => null);

  saveTrackerAccount(userId, providerId, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken ?? null,
    expiresAt: result.expiresIn ? Date.now() + result.expiresIn * 1000 : null,
    username,
    lastSyncedAt: new Date().toISOString(),
  });

  return { status: 'authorized', username };
}

export function disconnectProvider(userId: number, providerId: TrackerProviderId): void {
  disconnectTrackerAccount(userId, providerId);
  cacheStore.delete(`tracker_watchlist:${userId}:${providerId}:fr`);
  cacheStore.delete(`tracker_watchlist:${userId}:${providerId}:en`);
}

async function enrichEntryWithTmdb(
  entry: TrackerRawWatchlistEntry,
  providerId: TrackerProviderId,
  language: string,
): Promise<TrackerWatchlistItem> {
  const tmdbType = entry.type === 'series' ? TmdbType.series : TmdbType.movie;
  const fallback: TrackerWatchlistItem = {
    tmdbId: entry.tmdbId,
    type: entry.type,
    title: entry.title,
    year: entry.year || 0,
    rating: 0,
    genre: 'Inconnu',
    poster: TMDB_FALLBACK_POSTER,
    plot: '',
    addedAt: entry.addedAt,
    provider: providerId,
  };

  try {
    const req = buildDetailsRequest(tmdbType, entry.tmdbId, {
      language: language === 'en' ? 'en-US' : 'fr-FR',
    });
    const details = (await proxyTmdb(req.path, req.query)) as Record<string, unknown>;
    const dateStr =
      entry.type === 'series' ? asString(details.first_air_date) : asString(details.release_date);
    const year = dateStr ? new Date(dateStr).getFullYear() : entry.year || 0;
    const genres = Array.isArray(details.genres)
      ? (details.genres as Array<{ name?: string }>)
      : [];
    const posterPath = typeof details.poster_path === 'string' ? details.poster_path : null;

    return {
      tmdbId: entry.tmdbId,
      type: entry.type,
      title: asString(details.title || details.name, entry.title),
      year: Number.isFinite(year) ? year : 0,
      rating: Math.round(Number(details.vote_average || 0) * 10) / 10,
      genre: genres[0]?.name || 'Inconnu',
      poster: posterPath ? `${TMDB_IMAGE_BASE}${posterPath}` : TMDB_FALLBACK_POSTER,
      plot: asString(details.overview),
      language:
        typeof details.original_language === 'string' ? details.original_language : undefined,
      releaseDate: dateStr || undefined,
      addedAt: entry.addedAt,
      provider: providerId,
    };
  } catch {
    return fallback;
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;

  async function runNext(): Promise<void> {
    if (index >= items.length) return;
    const currentIndex = index++;
    results[currentIndex] = await mapper(items[currentIndex]);
    return runNext();
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runNext());
  await Promise.all(workers);
  return results;
}

export async function getProviderWatchlist(
  userId: number,
  providerId: TrackerProviderId,
  language = 'fr',
  refresh = false,
): Promise<TrackerWatchlistItem[]> {
  const cacheKey = `tracker_watchlist:${userId}:${providerId}:${language}`;
  if (!refresh) {
    const cached = cacheStore.get(cacheKey) as
      { data: TrackerWatchlistItem[]; expire: number } | undefined;
    if (cached && cached.expire > Date.now()) {
      return cached.data;
    }
  }

  const { credentials, accessToken } = await getValidAccessToken(userId, providerId);
  const provider = TRACKER_PROVIDERS[providerId];
  const rawEntries = await provider.fetchWatchlist(credentials, accessToken);

  const items = await mapWithConcurrency(rawEntries, 6, (entry) =>
    enrichEntryWithTmdb(entry, providerId, language),
  );

  saveTrackerAccount(userId, providerId, { lastSyncedAt: new Date().toISOString() });
  cacheStore.set(cacheKey, {
    data: items,
    expire: Date.now() + WATCHLIST_CACHE_TTL_MS,
  });

  return items;
}

export async function importProviderWatchlist(
  userId: number,
  providerId: TrackerProviderId,
  options: { autoGrab?: boolean; tmdbIds?: number[] } = {},
): Promise<TrackerImportResult> {
  const { credentials, accessToken } = await getValidAccessToken(userId, providerId);
  const provider = TRACKER_PROVIDERS[providerId];
  const rawEntries = await provider.fetchWatchlist(credentials, accessToken);

  const existingWishlist = await getWishlist(userId);
  const existingKeys = new Set(existingWishlist.map((item) => `${item.type}:${item.tmdb}`));

  const targetIds =
    Array.isArray(options.tmdbIds) && options.tmdbIds.length > 0 ? new Set(options.tmdbIds) : null;

  let imported = 0;
  let skipped = 0;
  let failed = 0;

  const pendingEntries: TrackerRawWatchlistEntry[] = [];
  for (const entry of rawEntries) {
    if (targetIds && !targetIds.has(entry.tmdbId)) continue;
    const key = `${entry.type}:${entry.tmdbId}`;
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }
    existingKeys.add(key);
    pendingEntries.push(entry);
  }

  await pendingEntries.reduce<Promise<void>>(
    (chain, entry) =>
      chain.then(async () => {
        try {
          await addToWishlist(
            userId,
            entry.tmdbId,
            entry.type,
            undefined,
            undefined,
            Boolean(options.autoGrab),
          );
          imported += 1;
        } catch {
          failed += 1;
        }
      }),
    Promise.resolve(),
  );

  saveTrackerAccount(userId, providerId, { lastSyncedAt: new Date().toISOString() });
  return { imported, skipped, failed };
}

export async function syncWatchedHistory(
  userId: number,
  refresh = false,
): Promise<TrackerWatchedMap> {
  if (!refresh) {
    const cached = getCachedWatched(userId);
    if (cached.updatedAt) {
      const age = Date.now() - new Date(cached.updatedAt).getTime();
      if (age < 10 * 60 * 1000) {
        return cached;
      }
    }
  }

  const allMovies = new Set<number>();
  const allSeries = new Set<number>();

  const connectedProviders = TRACKER_PROVIDER_IDS.filter((providerId) =>
    Boolean(getTrackerAccount(userId, providerId).accessToken),
  );

  const watchedResults = await Promise.all(
    connectedProviders.map(async (providerId) => {
      try {
        const { credentials, accessToken } = await getValidAccessToken(userId, providerId);
        return await TRACKER_PROVIDERS[providerId].fetchWatched(credentials, accessToken);
      } catch {
        // Ignore single-provider sync error so other connected trackers still succeed
        return { movies: [], series: [] };
      }
    }),
  );

  for (const watched of watchedResults) {
    for (const id of watched.movies) allMovies.add(id);
    for (const id of watched.series) allSeries.add(id);
  }

  return saveCachedWatched(userId, {
    movies: Array.from(allMovies),
    series: Array.from(allSeries),
  });
}

export async function markMediaWatched(
  userId: number,
  providerId: TrackerProviderId,
  tmdbId: number,
  type: 'movie' | 'series',
): Promise<void> {
  const { credentials, accessToken } = await getValidAccessToken(userId, providerId);
  await TRACKER_PROVIDERS[providerId].markWatched(credentials, accessToken, tmdbId, type);

  const cached = getCachedWatched(userId);
  if (type === 'movie') {
    cached.movies.push(tmdbId);
  } else {
    cached.series.push(tmdbId);
  }
  saveCachedWatched(userId, cached);
}

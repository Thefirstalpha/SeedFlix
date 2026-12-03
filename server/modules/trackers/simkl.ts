import type { TrackerDeviceAuthResponse, TrackerWatchedMap } from '../../../common/trackers';
import { ErrorCode } from '../errors';
import type {
  TrackerCredentials,
  TrackerProvider,
  TrackerRawWatchlistEntry,
  TrackerTokenResult,
} from './types';
import { asString } from './types';

const SIMKL_API_BASE = 'https://api.simkl.com';

function buildHeaders(clientId: string, accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'simkl-api-key': clientId,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

function extractSimklEntries(
  items: unknown,
  type: 'movie' | 'series',
  mediaKey: 'movie' | 'show',
): TrackerRawWatchlistEntry[] {
  if (!Array.isArray(items)) return [];
  const result: TrackerRawWatchlistEntry[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const media = (entry[mediaKey] || entry.show || entry.movie) as
      { title?: string; year?: number; ids?: { tmdb?: string | number } } | undefined;
    const tmdbId = Number(media?.ids?.tmdb);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;

    result.push({
      tmdbId,
      type,
      title: media?.title || 'Unknown',
      year: media?.year,
      addedAt:
        typeof entry.added_to_watchlist_at === 'string' ? entry.added_to_watchlist_at : undefined,
    });
  }
  return result;
}

function extractSimklWatchedIds(items: unknown, mediaKey: 'movie' | 'show'): number[] {
  if (!Array.isArray(items)) return [];
  const ids: number[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const media = (entry[mediaKey] || entry.show || entry.movie) as
      { ids?: { tmdb?: string | number } } | undefined;
    const tmdbId = Number(media?.ids?.tmdb);
    if (Number.isFinite(tmdbId) && tmdbId > 0) {
      ids.push(tmdbId);
    }
  }
  return ids;
}

export const simklProvider: TrackerProvider = {
  id: 'simkl',
  name: 'Simkl',
  requiresClientSecret: false,

  async startDeviceAuth(credentials: TrackerCredentials): Promise<TrackerDeviceAuthResponse> {
    const url = new URL(`${SIMKL_API_BASE}/oauth/pin`);
    url.searchParams.set('client_id', credentials.clientId);

    const response = await fetch(url);
    if (!response.ok) {
      throw new ErrorCode('Simkl PIN auth initialization failed');
    }

    const data = (await response.json()) as Record<string, unknown>;
    const userCode = asString(data.user_code);
    return {
      provider: 'simkl',
      deviceCode: userCode,
      userCode,
      verificationUrl: asString(data.verification_url, 'https://simkl.com/pin'),
      expiresIn: Number(data.expires_in || 900),
      interval: Number(data.interval || 5),
    };
  },

  async pollDeviceToken(
    credentials: TrackerCredentials,
    deviceCode: string,
  ): Promise<TrackerTokenResult> {
    const url = new URL(`${SIMKL_API_BASE}/oauth/pin/${encodeURIComponent(deviceCode)}`);
    url.searchParams.set('client_id', credentials.clientId);

    const response = await fetch(url);
    if (!response.ok) {
      return { status: 'pending' };
    }

    const data = (await response.json()) as Record<string, unknown>;
    if (data.result === 'OK' && data.access_token) {
      return {
        status: 'authorized',
        accessToken: asString(data.access_token),
      };
    }

    if (data.message === 'Authorization pending') {
      return { status: 'pending' };
    }

    return { status: 'pending' };
  },

  async fetchUsername(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<string | null> {
    const response = await fetch(`${SIMKL_API_BASE}/users/settings`, {
      method: 'POST',
      headers: buildHeaders(credentials.clientId, accessToken),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { user?: { name?: string } };
    return data.user?.name || null;
  },

  async fetchWatchlist(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerRawWatchlistEntry[]> {
    const headers = buildHeaders(credentials.clientId, accessToken);
    const [moviesRes, tvRes, animeRes] = await Promise.all([
      fetch(`${SIMKL_API_BASE}/sync/all-items/movies/plantowatch?extended=full`, { headers }),
      fetch(`${SIMKL_API_BASE}/sync/all-items/tv/plantowatch?extended=full`, { headers }),
      fetch(`${SIMKL_API_BASE}/sync/all-items/anime/plantowatch?extended=full`, { headers }),
    ]);

    if (!moviesRes.ok && !tvRes.ok) {
      throw new ErrorCode('Failed to fetch Simkl watchlist');
    }

    const moviesJson = moviesRes.ok ? ((await moviesRes.json()) as { movies?: unknown[] }) : {};
    const tvJson = tvRes.ok ? ((await tvRes.json()) as { shows?: unknown[] }) : {};
    const animeJson = animeRes.ok ? ((await animeRes.json()) as { anime?: unknown[] }) : {};

    return [
      ...extractSimklEntries(moviesJson.movies, 'movie', 'movie'),
      ...extractSimklEntries(tvJson.shows, 'series', 'show'),
      ...extractSimklEntries(animeJson.anime, 'series', 'show'),
    ];
  },

  async fetchWatched(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerWatchedMap> {
    const headers = buildHeaders(credentials.clientId, accessToken);
    const [moviesRes, tvRes, animeRes] = await Promise.all([
      fetch(`${SIMKL_API_BASE}/sync/all-items/movies/completed`, { headers }),
      fetch(`${SIMKL_API_BASE}/sync/all-items/tv/completed`, { headers }),
      fetch(`${SIMKL_API_BASE}/sync/all-items/anime/completed`, { headers }),
    ]);

    if (!moviesRes.ok && !tvRes.ok) {
      throw new ErrorCode('Failed to fetch Simkl watched history');
    }

    const moviesJson = moviesRes.ok ? ((await moviesRes.json()) as { movies?: unknown[] }) : {};
    const tvJson = tvRes.ok ? ((await tvRes.json()) as { shows?: unknown[] }) : {};
    const animeJson = animeRes.ok ? ((await animeRes.json()) as { anime?: unknown[] }) : {};

    return {
      movies: extractSimklWatchedIds(moviesJson.movies, 'movie'),
      series: [
        ...extractSimklWatchedIds(tvJson.shows, 'show'),
        ...extractSimklWatchedIds(animeJson.anime, 'show'),
      ],
    };
  },

  async markWatched(
    credentials: TrackerCredentials,
    accessToken: string,
    tmdbId: number,
    type: 'movie' | 'series',
  ): Promise<void> {
    const payload =
      type === 'movie'
        ? { movies: [{ ids: { tmdb: tmdbId } }] }
        : { shows: [{ ids: { tmdb: tmdbId } }] };

    const response = await fetch(`${SIMKL_API_BASE}/sync/history`, {
      method: 'POST',
      headers: buildHeaders(credentials.clientId, accessToken),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new ErrorCode('Failed to mark item as watched on Simkl');
    }
  },
};

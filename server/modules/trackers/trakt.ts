import type { TrackerDeviceAuthResponse, TrackerWatchedMap } from '../../../common/trackers';
import { ErrorCode } from '../errors';
import type {
  TrackerCredentials,
  TrackerProvider,
  TrackerRawWatchlistEntry,
  TrackerTokenResult,
} from './types';
import { asString } from './types';

const TRAKT_API_BASE = 'https://api.trakt.tv';

function buildHeaders(clientId: string, accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'trakt-api-version': '2',
    'trakt-api-key': clientId,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

export const traktProvider: TrackerProvider = {
  id: 'trakt',
  name: 'Trakt.tv',
  requiresClientSecret: true,

  async startDeviceAuth(credentials: TrackerCredentials): Promise<TrackerDeviceAuthResponse> {
    const response = await fetch(`${TRAKT_API_BASE}/oauth/device/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: credentials.clientId }),
    });

    if (!response.ok) {
      throw new ErrorCode('Trakt device auth initialization failed');
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      provider: 'trakt',
      deviceCode: asString(data.device_code),
      userCode: asString(data.user_code),
      verificationUrl: asString(data.verification_url, 'https://trakt.tv/activate'),
      expiresIn: Number(data.expires_in || 600),
      interval: Number(data.interval || 5),
    };
  },

  async pollDeviceToken(
    credentials: TrackerCredentials,
    deviceCode: string,
  ): Promise<TrackerTokenResult> {
    const response = await fetch(`${TRAKT_API_BASE}/oauth/device/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: deviceCode,
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret || '',
      }),
    });

    if (response.status === 200) {
      const data = (await response.json()) as Record<string, unknown>;
      return {
        status: 'authorized',
        accessToken: asString(data.access_token),
        refreshToken: data.refresh_token ? asString(data.refresh_token) : undefined,
        expiresIn: Number(data.expires_in || 7776000),
      };
    }

    if (response.status === 400) return { status: 'slow_down' };
    if (response.status === 404) return { status: 'pending' };
    if (response.status === 410) return { status: 'expired' };
    if (response.status === 418 || response.status === 409) return { status: 'denied' };

    return { status: 'pending' };
  },

  async refreshAccessToken(
    credentials: TrackerCredentials,
    refreshToken: string,
  ): Promise<TrackerTokenResult | null> {
    if (!refreshToken || !credentials.clientSecret) return null;
    const response = await fetch(`${TRAKT_API_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: refreshToken,
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        redirect_uri: 'urn:ietf:wg:oauth:2.0:oob',
        grant_type: 'refresh_token',
      }),
    });

    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    return {
      status: 'authorized',
      accessToken: asString(data.access_token),
      refreshToken: data.refresh_token ? asString(data.refresh_token) : refreshToken,
      expiresIn: Number(data.expires_in || 7776000),
    };
  },

  async fetchUsername(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<string | null> {
    const response = await fetch(`${TRAKT_API_BASE}/users/me`, {
      headers: buildHeaders(credentials.clientId, accessToken),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { username?: string };
    return data.username || null;
  },

  async fetchWatchlist(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerRawWatchlistEntry[]> {
    const headers = buildHeaders(credentials.clientId, accessToken);
    const [moviesRes, showsRes] = await Promise.all([
      fetch(`${TRAKT_API_BASE}/sync/watchlist/movies`, { headers }),
      fetch(`${TRAKT_API_BASE}/sync/watchlist/shows`, { headers }),
    ]);

    if (!moviesRes.ok || !showsRes.ok) {
      throw new ErrorCode('Failed to fetch Trakt watchlist');
    }

    const movies = (await moviesRes.json()) as Array<{
      listed_at?: string;
      movie?: { title?: string; year?: number; ids?: { tmdb?: number } };
    }>;
    const shows = (await showsRes.json()) as Array<{
      listed_at?: string;
      show?: { title?: string; year?: number; ids?: { tmdb?: number } };
    }>;

    const entries: TrackerRawWatchlistEntry[] = [];

    for (const item of movies) {
      const tmdbId = Number(item.movie?.ids?.tmdb);
      if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;
      entries.push({
        tmdbId,
        type: 'movie',
        title: item.movie?.title || 'Unknown',
        year: item.movie?.year,
        addedAt: item.listed_at,
      });
    }

    for (const item of shows) {
      const tmdbId = Number(item.show?.ids?.tmdb);
      if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;
      entries.push({
        tmdbId,
        type: 'series',
        title: item.show?.title || 'Unknown',
        year: item.show?.year,
        addedAt: item.listed_at,
      });
    }

    return entries;
  },

  async fetchWatched(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerWatchedMap> {
    const headers = buildHeaders(credentials.clientId, accessToken);
    const [moviesRes, showsRes] = await Promise.all([
      fetch(`${TRAKT_API_BASE}/sync/watched/movies`, { headers }),
      fetch(`${TRAKT_API_BASE}/sync/watched/shows`, { headers }),
    ]);

    if (!moviesRes.ok || !showsRes.ok) {
      throw new ErrorCode('Failed to fetch Trakt watched history');
    }

    const moviesData = (await moviesRes.json()) as Array<{
      movie?: { ids?: { tmdb?: number } };
    }>;
    const showsData = (await showsRes.json()) as Array<{
      show?: { ids?: { tmdb?: number } };
    }>;

    const movies = moviesData
      .map((item) => Number(item.movie?.ids?.tmdb))
      .filter((id) => Number.isFinite(id) && id > 0);

    const series = showsData
      .map((item) => Number(item.show?.ids?.tmdb))
      .filter((id) => Number.isFinite(id) && id > 0);

    return { movies, series };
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

    const response = await fetch(`${TRAKT_API_BASE}/sync/history`, {
      method: 'POST',
      headers: buildHeaders(credentials.clientId, accessToken),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new ErrorCode('Failed to mark item as watched on Trakt');
    }
  },
};

import crypto from 'node:crypto';
import { URLSearchParams } from 'node:url';
import type { TrackerDeviceAuthResponse, TrackerWatchedMap } from '../../../common/trackers';
import { ErrorCode } from '../errors';
import type {
  TrackerCredentials,
  TrackerProvider,
  TrackerRawWatchlistEntry,
  TrackerTokenResult,
} from './types';
import { asString } from './types';

const REFRACT_BASE = 'https://getrefract.app';
const REFRACT_API_BASE = `${REFRACT_BASE}/v1`;
const REFRACT_SCOPES = 'profile:read library:read history:read history:write offline_access';

function buildHeaders(accessToken: string): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };
}

interface RefractPageItem {
  type?: string;
  title?: string;
  year?: number;
  added_at?: string;
  ids?: {
    refract?: string;
    tmdb?: number | null;
  };
}

interface RefractPaginatedResponse {
  data?: RefractPageItem[];
  next_cursor?: string | null;
  has_more?: boolean;
}

async function fetchAllPages(
  path: string,
  accessToken: string,
  maxPages = 10,
): Promise<RefractPageItem[]> {
  const items: RefractPageItem[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    const url = new URL(`${REFRACT_API_BASE}${path}`);
    if (cursor) {
      url.searchParams.set('cursor', cursor);
    }

    const response = await fetch(url, { headers: buildHeaders(accessToken) });
    if (!response.ok) {
      throw new ErrorCode(`Refract API request failed (${response.status})`);
    }

    const body = (await response.json()) as RefractPaginatedResponse;
    if (Array.isArray(body.data)) {
      items.push(...body.data);
    }

    if (!body.has_more || !body.next_cursor) {
      break;
    }
    cursor = body.next_cursor;
  }

  return items;
}

export const refractProvider: TrackerProvider = {
  id: 'refract',
  name: 'Refract',
  requiresClientSecret: false,

  async startDeviceAuth(credentials: TrackerCredentials): Promise<TrackerDeviceAuthResponse> {
    const body = new URLSearchParams({
      client_id: credentials.clientId,
      scope: REFRACT_SCOPES,
      resource: REFRACT_API_BASE,
    });

    const response = await fetch(`${REFRACT_BASE}/api/auth/device/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      throw new ErrorCode('Refract device auth initialization failed');
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      provider: 'refract',
      deviceCode: asString(data.device_code),
      userCode: asString(data.user_code),
      verificationUrl: asString(
        data.verification_uri || data.verification_url,
        `${REFRACT_BASE}/device`,
      ),
      expiresIn: Number(data.expires_in || 600),
      interval: Number(data.interval || 5),
    };
  },

  async pollDeviceToken(
    credentials: TrackerCredentials,
    deviceCode: string,
  ): Promise<TrackerTokenResult> {
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: deviceCode,
      client_id: credentials.clientId,
    });
    if (credentials.clientSecret) {
      body.set('client_secret', credentials.clientSecret);
    }

    const response = await fetch(`${REFRACT_BASE}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.ok && data.access_token) {
      return {
        status: 'authorized',
        accessToken: asString(data.access_token),
        refreshToken: data.refresh_token ? asString(data.refresh_token) : undefined,
        expiresIn: Number(data.expires_in || 3600),
      };
    }

    const err = asString(data.error);
    if (err === 'slow_down') return { status: 'slow_down' };
    if (err === 'expired_token') return { status: 'expired' };
    if (err === 'access_denied') return { status: 'denied' };
    return { status: 'pending' };
  },

  async refreshAccessToken(
    credentials: TrackerCredentials,
    refreshToken: string,
  ): Promise<TrackerTokenResult | null> {
    if (!refreshToken || !credentials.clientId) return null;
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: credentials.clientId,
      resource: REFRACT_API_BASE,
    });
    if (credentials.clientSecret) {
      body.set('client_secret', credentials.clientSecret);
    }

    const response = await fetch(`${REFRACT_BASE}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    if (!data.access_token) return null;
    return {
      status: 'authorized',
      accessToken: asString(data.access_token),
      refreshToken: data.refresh_token ? asString(data.refresh_token) : refreshToken,
      expiresIn: Number(data.expires_in || 3600),
    };
  },

  async fetchUsername(
    _credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<string | null> {
    const response = await fetch(`${REFRACT_API_BASE}/me`, {
      headers: buildHeaders(accessToken),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { username?: string; display_name?: string };
    return data.username || data.display_name || null;
  },

  async fetchWatchlist(
    _credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerRawWatchlistEntry[]> {
    const items = await fetchAllPages('/watchlist', accessToken);
    const entries: TrackerRawWatchlistEntry[] = [];

    for (const item of items) {
      const tmdbId = Number(item.ids?.tmdb);
      if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;
      if (item.type !== 'movie' && item.type !== 'show') continue;

      entries.push({
        tmdbId,
        type: item.type === 'show' ? 'series' : 'movie',
        title: item.title || 'Unknown',
        year: item.year,
        addedAt: item.added_at,
      });
    }

    return entries;
  },

  async fetchWatched(
    _credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerWatchedMap> {
    const [completed, upToDate] = await Promise.all([
      fetchAllPages('/library?status=completed', accessToken),
      fetchAllPages('/library?status=up_to_date', accessToken),
    ]);

    const movies: number[] = [];
    const series: number[] = [];

    for (const item of [...completed, ...upToDate]) {
      const tmdbId = Number(item.ids?.tmdb);
      if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;
      if (item.type === 'movie') movies.push(tmdbId);
      else if (item.type === 'show') series.push(tmdbId);
    }

    return { movies, series };
  },

  async markWatched(
    _credentials: TrackerCredentials,
    accessToken: string,
    tmdbId: number,
    type: 'movie' | 'series',
  ): Promise<void> {
    const refractType = type === 'series' ? 'show' : 'movie';
    const lookupRes = await fetch(`${REFRACT_API_BASE}/search/tmdb/${tmdbId}?type=${refractType}`, {
      headers: buildHeaders(accessToken),
    });
    if (!lookupRes.ok) {
      throw new ErrorCode('Failed to look up title on Refract');
    }
    const lookupJson = (await lookupRes.json()) as { data?: RefractPageItem[] };
    const refractId = lookupJson.data?.[0]?.ids?.refract;
    if (!refractId) {
      throw new ErrorCode('Title not found on Refract');
    }

    if (type === 'movie') {
      const res = await fetch(`${REFRACT_API_BASE}/history/movies`, {
        method: 'POST',
        headers: {
          ...buildHeaders(accessToken),
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          movie_id: refractId,
          watched_at: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        throw new ErrorCode('Failed to log movie play on Refract');
      }
      return;
    }

    const res = await fetch(`${REFRACT_API_BASE}/library/${refractId}`, {
      method: 'PUT',
      headers: buildHeaders(accessToken),
      body: JSON.stringify({ status: 'completed' }),
    });
    if (!res.ok) {
      throw new ErrorCode('Failed to update show status on Refract');
    }
  },
};

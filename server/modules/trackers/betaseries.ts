import type { TrackerDeviceAuthResponse, TrackerWatchedMap } from '../../../common/trackers';
import { ErrorCode } from '../errors';
import type {
  TrackerCredentials,
  TrackerProvider,
  TrackerRawWatchlistEntry,
  TrackerTokenResult,
} from './types';
import { asString } from './types';

const BETASERIES_API_BASE = 'https://api.betaseries.com';

function buildHeaders(clientId: string, accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-BetaSeries-Key': clientId,
    'X-BetaSeries-Version': '3.0',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

interface BetaSeriesMovie {
  id: number;
  title?: string;
  themoviedb_id?: number | string | null;
  production_year?: number;
  user?: {
    status?: number; // 0 = to watch, 1 = watched, 2 = don't want to watch
  };
}

interface BetaSeriesShow {
  id: number;
  title?: string;
  themoviedb_id?: number | string | null;
  creation?: string | number;
  user?: {
    archived?: boolean;
    remaining?: number;
  };
}

function parseBetaSeriesWatchlistMovies(
  movies: BetaSeriesMovie[] | undefined,
): TrackerRawWatchlistEntry[] {
  const entries: TrackerRawWatchlistEntry[] = [];
  for (const movie of movies || []) {
    const tmdbId = Number(movie.themoviedb_id);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;
    if (movie.user?.status !== undefined && movie.user.status !== 0) continue;
    entries.push({
      tmdbId,
      type: 'movie',
      title: movie.title || 'Unknown',
      year: movie.production_year,
    });
  }
  return entries;
}

function parseBetaSeriesWatchlistShows(
  shows: BetaSeriesShow[] | undefined,
): TrackerRawWatchlistEntry[] {
  const entries: TrackerRawWatchlistEntry[] = [];
  for (const show of shows || []) {
    const tmdbId = Number(show.themoviedb_id);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;
    if (show.user?.archived) continue;
    entries.push({
      tmdbId,
      type: 'series',
      title: show.title || 'Unknown',
      year: show.creation ? Number(show.creation) : undefined,
    });
  }
  return entries;
}

export const betaseriesProvider: TrackerProvider = {
  id: 'betaseries',
  name: 'BetaSeries',
  requiresClientSecret: true,

  async startDeviceAuth(credentials: TrackerCredentials): Promise<TrackerDeviceAuthResponse> {
    const response = await fetch(`${BETASERIES_API_BASE}/oauth/device`, {
      method: 'POST',
      headers: buildHeaders(credentials.clientId),
    });

    if (!response.ok) {
      throw new ErrorCode('BetaSeries device auth initialization failed');
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      provider: 'betaseries',
      deviceCode: asString(data.device_code),
      userCode: asString(data.user_code),
      verificationUrl: asString(data.verification_url, 'https://www.betaseries.com/device'),
      expiresIn: Number(data.expires_in || 1800),
      interval: Number(data.interval || 5),
    };
  },

  async pollDeviceToken(
    credentials: TrackerCredentials,
    deviceCode: string,
  ): Promise<TrackerTokenResult> {
    const response = await fetch(`${BETASERIES_API_BASE}/oauth/access_token`, {
      method: 'POST',
      headers: buildHeaders(credentials.clientId),
      body: JSON.stringify({
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret || '',
        code: deviceCode,
      }),
    });

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.ok && data.access_token) {
      return {
        status: 'authorized',
        accessToken: asString(data.access_token),
      };
    }

    const errors = Array.isArray(data.errors) ? data.errors : [];
    const firstCode = Number((errors[0] as { code?: number } | undefined)?.code);
    if (firstCode === 4003) return { status: 'expired' };
    if (firstCode === 4004) return { status: 'denied' };
    return { status: 'pending' };
  },

  async fetchUsername(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<string | null> {
    const response = await fetch(`${BETASERIES_API_BASE}/members/infos`, {
      headers: buildHeaders(credentials.clientId, accessToken),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { member?: { login?: string } };
    return data.member?.login || null;
  },

  async fetchWatchlist(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerRawWatchlistEntry[]> {
    const headers = buildHeaders(credentials.clientId, accessToken);
    const [moviesRes, showsRes] = await Promise.all([
      fetch(`${BETASERIES_API_BASE}/movies/member?state=0`, { headers }),
      fetch(`${BETASERIES_API_BASE}/shows/member`, { headers }),
    ]);

    if (!moviesRes.ok && !showsRes.ok) {
      throw new ErrorCode('Failed to fetch BetaSeries watchlist');
    }

    const moviesJson = moviesRes.ok
      ? ((await moviesRes.json()) as { movies?: BetaSeriesMovie[] })
      : {};
    const showsJson = showsRes.ok ? ((await showsRes.json()) as { shows?: BetaSeriesShow[] }) : {};

    return [
      ...parseBetaSeriesWatchlistMovies(moviesJson.movies),
      ...parseBetaSeriesWatchlistShows(showsJson.shows),
    ];
  },

  async fetchWatched(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerWatchedMap> {
    const headers = buildHeaders(credentials.clientId, accessToken);
    const [moviesRes, showsRes] = await Promise.all([
      fetch(`${BETASERIES_API_BASE}/movies/member?state=1`, { headers }),
      fetch(`${BETASERIES_API_BASE}/shows/member`, { headers }),
    ]);

    if (!moviesRes.ok && !showsRes.ok) {
      throw new ErrorCode('Failed to fetch BetaSeries watched history');
    }

    const moviesJson = moviesRes.ok
      ? ((await moviesRes.json()) as { movies?: BetaSeriesMovie[] })
      : {};
    const showsJson = showsRes.ok ? ((await showsRes.json()) as { shows?: BetaSeriesShow[] }) : {};

    const movies = (moviesJson.movies || [])
      .filter((m) => m.user?.status === undefined || m.user.status === 1)
      .map((m) => Number(m.themoviedb_id))
      .filter((id) => Number.isFinite(id) && id > 0);

    const series = (showsJson.shows || [])
      .filter((s) => s.user && (s.user.archived || s.user.remaining === 0))
      .map((s) => Number(s.themoviedb_id))
      .filter((id) => Number.isFinite(id) && id > 0);

    return { movies, series };
  },

  async markWatched(
    credentials: TrackerCredentials,
    accessToken: string,
    tmdbId: number,
    type: 'movie' | 'series',
  ): Promise<void> {
    const headers = buildHeaders(credentials.clientId, accessToken);
    if (type === 'movie') {
      const lookupRes = await fetch(`${BETASERIES_API_BASE}/movies/movie?themoviedb_id=${tmdbId}`, {
        headers,
      });
      const lookupJson = (await lookupRes.json().catch(() => ({}))) as {
        movie?: { id?: number };
      };
      const bsId = lookupJson.movie?.id;
      if (!bsId) {
        throw new ErrorCode('Movie not found on BetaSeries');
      }
      const res = await fetch(`${BETASERIES_API_BASE}/movies/movie`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ id: bsId, state: 1 }),
      });
      if (!res.ok) {
        throw new ErrorCode('Failed to mark movie as watched on BetaSeries');
      }
      return;
    }

    const lookupRes = await fetch(`${BETASERIES_API_BASE}/shows/display?themoviedb_id=${tmdbId}`, {
      headers,
    });
    const lookupJson = (await lookupRes.json().catch(() => ({}))) as {
      show?: { id?: number };
    };
    const showId = lookupJson.show?.id;
    if (!showId) {
      throw new ErrorCode('Show not found on BetaSeries');
    }
    const res = await fetch(`${BETASERIES_API_BASE}/shows/show`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: showId }),
    });
    if (!res.ok) {
      throw new ErrorCode('Failed to mark show on BetaSeries');
    }
  },
};

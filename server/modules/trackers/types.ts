import type {
  TrackerDeviceAuthResponse,
  TrackerProviderId,
  TrackerWatchedMap,
} from '../../../common/trackers';

export function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

export interface StoredTrackerAccount {
  provider: TrackerProviderId;
  clientId?: string | null;
  clientSecret?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresAt?: number | null;
  username?: string | null;
  lastSyncedAt?: string | null;
}

export interface TrackerCredentials {
  clientId: string;
  clientSecret?: string;
}

export interface TrackerRawWatchlistEntry {
  tmdbId: number;
  type: 'movie' | 'series';
  title: string;
  year?: number;
  addedAt?: string;
}

export interface TrackerTokenResult {
  status: 'pending' | 'authorized' | 'slow_down' | 'expired' | 'denied';
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  username?: string | null;
}

export interface TrackerProvider {
  readonly id: TrackerProviderId;
  readonly name: string;
  readonly requiresClientSecret: boolean;

  startDeviceAuth(credentials: TrackerCredentials): Promise<TrackerDeviceAuthResponse>;
  pollDeviceToken(credentials: TrackerCredentials, deviceCode: string): Promise<TrackerTokenResult>;
  refreshAccessToken?(
    credentials: TrackerCredentials,
    refreshToken: string,
  ): Promise<TrackerTokenResult | null>;
  fetchUsername(credentials: TrackerCredentials, accessToken: string): Promise<string | null>;
  fetchWatchlist(
    credentials: TrackerCredentials,
    accessToken: string,
  ): Promise<TrackerRawWatchlistEntry[]>;
  fetchWatched(credentials: TrackerCredentials, accessToken: string): Promise<TrackerWatchedMap>;
  markWatched(
    credentials: TrackerCredentials,
    accessToken: string,
    tmdbId: number,
    type: 'movie' | 'series',
  ): Promise<void>;
}

export type TrackerProviderId = 'trakt' | 'simkl' | 'betaseries' | 'refract';

export interface TrackerAccountStatus {
  provider: TrackerProviderId;
  name: string;
  connected: boolean;
  configured: boolean;
  username?: string | null;
  lastSyncedAt?: string | null;
}

export interface TrackerDeviceAuthResponse {
  provider: TrackerProviderId;
  deviceCode: string;
  userCode: string;
  verificationUrl: string;
  expiresIn: number;
  interval: number;
}

export interface TrackerDevicePollResponse {
  status: 'pending' | 'authorized' | 'slow_down' | 'expired' | 'denied';
  username?: string | null;
}

export interface TrackerWatchlistItem {
  tmdbId: number;
  type: 'movie' | 'series';
  title: string;
  year: number;
  rating: number;
  genre: string;
  poster: string;
  plot: string;
  language?: string;
  releaseDate?: string;
  addedAt?: string;
  provider: TrackerProviderId;
}

export interface TrackerWatchedMap {
  movies: number[];
  series: number[];
  updatedAt?: string;
}

export interface TrackerImportResult {
  imported: number;
  skipped: number;
  failed: number;
}

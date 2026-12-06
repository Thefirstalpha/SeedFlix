
export interface IndexerMovieResponse {
  ok: boolean;
  items: IndexerMovieResult[];
  lastCheckedAt?: string;
}

export interface IndexerSeriesResponse {
  ok: boolean;
  items: IndexerSeriesResult[];
  lastCheckedAt?: string;
}

export type AvailabilityStatus = 'available' | 'unavailable';

export type AvailabilitySource = 'manual_search' | 'rss' | 'auto_prefetch' | 'wishlist';

export interface IndexerAvailabilitySummary {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  status: AvailabilityStatus;
  matchesUserFilters: boolean;
  resultCount: number;
  maxSeeders: number | null;
  qualities: string[];
  languages: string[];
  seasons?: number[];
  source: AvailabilitySource;
  lastCheckedAt: string;
  expiresAt: string | null;
}

export interface AvailabilityBatchItemQuery {
  type: 'movie' | 'series';
  tmdbId: number;
}

export interface AvailabilityBatchResponse {
  ok: boolean;
  items: Record<string, IndexerAvailabilitySummary>;
}

export type AvailabilityFilterMode = 'all' | 'available_only' | 'hide_unavailable';

export interface AvailabilityCatalogItem {
  type: 'movie' | 'series';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  year: number;
  rating: number;
  genres: string[];
  availability: IndexerAvailabilitySummary;
}

export interface AvailabilityCatalogResponse {
  ok: boolean;
  items: AvailabilityCatalogItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AvailabilityCacheStats {
  total: number;
  available: number;
  unavailable: number;
  lastUpdatedAt: string | null;
}

export interface PrefetchQuotaStatus {
  enabled: boolean;
  intervalSeconds: number;
  dailyLimit: number;
  dailyUsed: number;
  queueSize: number;
  lastPrefetchAt: string | null;
}

export interface AvailabilityStatsResponse {
  ok: boolean;
  stats: AvailabilityCacheStats;
  prefetch: PrefetchQuotaStatus;
}


export interface WishlistMatchInfo {
  tmdbId: number;
  type: 'movie' | 'series';
  seasonNumber?: number;
  episodeNumber?: number;
  isEntireSeason?: boolean;
  isAllSeasons?: boolean;
  autoGrab?: boolean;
}

export interface IndexerMovieResult {
  title: string;
  link: string;
  downloadUrl?: string;
  tmdbId?: string | null;
  imdbId?: string | null;
  guid: string;
  pubDate?: string;
  size?: number | null;
  sizeHuman?: string | null;
  seeders?: number | null;
  leechers?: number | null;
  quality?: string | null;
  language?: string | null;
  categories?: string[];
  matchedWishlist?: WishlistMatchInfo;
}


export interface IndexerSeriesResult {
  title: string;
  link: string;
  downloadUrl?: string;
  tmdbId?: string | null;
  imdbId?: string | null;
  guid: string;
  pubDate?: string;
  size?: number | null;
  sizeHuman?: string | null;
  seeders?: number | null;
  leechers?: number | null;
  quality?: string | null;
  language?: string | null;
  categories?: string[];
  attributes?: Record<string, string>;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  matchedWishlist?: WishlistMatchInfo;
}
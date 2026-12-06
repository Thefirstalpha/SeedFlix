import type {
  AvailabilityBatchItemQuery,
  AvailabilityBatchResponse,
  AvailabilityCatalogResponse,
  AvailabilityStatsResponse,
  IndexerAvailabilitySummary,
} from '../../../common/indexer';
import { API_BASE_URL } from '../config/tmdb';

export async function getAvailabilityBatch(
  items: AvailabilityBatchItemQuery[],
): Promise<Record<string, IndexerAvailabilitySummary>> {
  if (!Array.isArray(items) || items.length === 0) {
    return {};
  }

  try {
    const response = await fetch(`${API_BASE_URL}/indexer/availability/batch`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ items: items.slice(0, 200) }),
    });

    if (!response.ok) {
      return {};
    }

    const data = (await response.json()) as AvailabilityBatchResponse;
    return data?.ok && data.items ? data.items : {};
  } catch {
    return {};
  }
}

export function formatRelativeCheckedTime(isoDate: string, language: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (!Number.isFinite(timestamp)) {
    return isoDate;
  }

  const diffSeconds = Math.round((timestamp - Date.now()) / 1000);
  const absSeconds = Math.abs(diffSeconds);
  const locale = language === 'fr' ? 'fr-FR' : 'en-US';
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

  if (absSeconds < 60) {
    return rtf.format(diffSeconds, 'second');
  }
  const diffMinutes = Math.round(diffSeconds / 60);
  if (Math.abs(diffMinutes) < 60) {
    return rtf.format(diffMinutes, 'minute');
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) {
    return rtf.format(diffHours, 'hour');
  }
  const diffDays = Math.round(diffHours / 24);
  return rtf.format(diffDays, 'day');
}

export interface AvailableCatalogParams {
  type?: 'all' | 'movie' | 'series';
  page?: number;
  limit?: number;
  q?: string;
  genre?: string;
  yearFrom?: string;
  yearTo?: string;
  minRating?: string;
  sort?: 'updated' | 'rating' | 'year';
}

export async function getAvailableCatalog(
  params: AvailableCatalogParams,
): Promise<AvailabilityCatalogResponse> {
  const searchParams = new URLSearchParams();
  if (params.type) searchParams.set('type', params.type);
  if (params.page) searchParams.set('page', String(params.page));
  if (params.limit) searchParams.set('limit', String(params.limit));
  if (params.q) searchParams.set('q', params.q);
  if (params.genre && params.genre !== 'all') searchParams.set('genre', params.genre);
  if (params.yearFrom) searchParams.set('yearFrom', params.yearFrom);
  if (params.yearTo) searchParams.set('yearTo', params.yearTo);
  if (params.minRating && params.minRating !== '0') searchParams.set('minRating', params.minRating);
  if (params.sort) searchParams.set('sort', params.sort);

  const response = await fetch(
    `${API_BASE_URL}/indexer/availability/catalog?${searchParams.toString()}`,
    { credentials: 'include' },
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch available catalog: ${response.status}`);
  }

  return (await response.json()) as AvailabilityCatalogResponse;
}

export async function getAvailabilityStats(): Promise<AvailabilityStatsResponse> {
  const response = await fetch(`${API_BASE_URL}/indexer/availability/stats`, {
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch availability stats: ${response.status}`);
  }
  return (await response.json()) as AvailabilityStatsResponse;
}

export async function clearAvailabilityCache(): Promise<{ ok: boolean; deleted: number }> {
  const response = await fetch(`${API_BASE_URL}/indexer/availability/cache`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`Failed to clear availability cache: ${response.status}`);
  }
  return (await response.json()) as { ok: boolean; deleted: number };
}

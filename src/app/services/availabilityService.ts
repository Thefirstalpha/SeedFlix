import type {
  AvailabilityBatchItemQuery,
  AvailabilityBatchResponse,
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

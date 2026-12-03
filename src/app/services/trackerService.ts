import type {
  TrackerAccountStatus,
  TrackerDeviceAuthResponse,
  TrackerDevicePollResponse,
  TrackerImportResult,
  TrackerProviderId,
  TrackerWatchedMap,
  TrackerWatchlistItem,
} from '../../../common/trackers';

async function parseJsonOrThrow<T>(response: Response, fallbackMessage: string): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || fallbackMessage);
  }
  return data as T;
}

export async function getTrackerStatuses(): Promise<TrackerAccountStatus[]> {
  const response = await fetch('/api/trackers/status', {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ trackers: TrackerAccountStatus[] }>(
    response,
    'Failed to fetch tracker statuses',
  );
  return data.trackers;
}

export async function saveTrackerCredentials(
  provider: TrackerProviderId,
  clientId: string,
  clientSecret?: string,
): Promise<void> {
  const response = await fetch(`/api/trackers/${provider}/credentials`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  await parseJsonOrThrow(response, 'Failed to save tracker credentials');
}

export async function connectTrackerWithToken(
  provider: TrackerProviderId,
  token: string,
): Promise<{ username?: string | null }> {
  const response = await fetch(`/api/trackers/${provider}/token`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  return parseJsonOrThrow<{ username?: string | null }>(
    response,
    'Failed to connect with personal token',
  );
}

export async function startTrackerDeviceAuth(
  provider: TrackerProviderId,
): Promise<TrackerDeviceAuthResponse> {
  const response = await fetch(`/api/trackers/${provider}/auth/device`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJsonOrThrow<TrackerDeviceAuthResponse>(
    response,
    'Failed to start device authentication',
  );
}

export async function pollTrackerDeviceAuth(
  provider: TrackerProviderId,
  deviceCode: string,
): Promise<TrackerDevicePollResponse> {
  const response = await fetch(`/api/trackers/${provider}/auth/poll`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceCode }),
  });
  return parseJsonOrThrow<TrackerDevicePollResponse>(
    response,
    'Failed to poll device authentication',
  );
}

export async function disconnectTracker(provider: TrackerProviderId): Promise<void> {
  const response = await fetch(`/api/trackers/${provider}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  await parseJsonOrThrow(response, 'Failed to disconnect tracker');
}

export async function getTrackerWatchlist(
  provider: TrackerProviderId,
  language = 'fr',
  refresh = false,
): Promise<TrackerWatchlistItem[]> {
  const params = new URLSearchParams({ language });
  if (refresh) params.set('refresh', 'true');
  const response = await fetch(`/api/trackers/${provider}/watchlist?${params.toString()}`, {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ items: TrackerWatchlistItem[] }>(
    response,
    'Failed to fetch tracker watchlist',
  );
  return data.items;
}

export async function importTrackerWatchlist(
  provider: TrackerProviderId,
  autoGrab = false,
): Promise<TrackerImportResult> {
  const response = await fetch(`/api/trackers/${provider}/import`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoGrab }),
  });
  return parseJsonOrThrow<TrackerImportResult>(response, 'Failed to import tracker watchlist');
}

export async function getTrackerWatched(refresh = false): Promise<TrackerWatchedMap> {
  const params = refresh ? '?refresh=true' : '';
  const response = await fetch(`/api/trackers/watched${params}`, {
    credentials: 'include',
  });
  return parseJsonOrThrow<TrackerWatchedMap>(response, 'Failed to fetch watched history');
}

export async function markTrackerMediaWatched(
  provider: TrackerProviderId,
  tmdbId: number,
  type: 'movie' | 'series',
): Promise<void> {
  const response = await fetch(`/api/trackers/${provider}/watched`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tmdbId, type }),
  });
  await parseJsonOrThrow(response, 'Failed to mark media as watched');
}

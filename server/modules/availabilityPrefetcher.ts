import type { PrefetchQuotaStatus } from '../../common/indexer';
import type { IndexerSettings } from '../../common/settings';
import { getUsers } from './auth';
import {
  computeIndexerScope,
  getPrefetchQueueSize,
  pickNextPrefetchCandidate,
} from './availabilityCache';
import { emitToAllUsers } from './events';
import { getIndexerSettings, searchMovieIndexer, searchSeriesIndexer } from './indexer';
import { getWishlist } from './wishlist';

const PREFETCH_TICK_MS = 15_000;
const DEFAULT_INTERVAL_SECONDS = 60;
const MIN_INTERVAL_SECONDS = 15;
const DEFAULT_DAILY_LIMIT = 100;

interface ScopeQuotaState {
  dayKey: string;
  dailyUsed: number;
  lastRequestAtMs: number;
  lastPrefetchAt: string | null;
}

const quotaByScope = new Map<string, ScopeQuotaState>();
let prefetchTimer: NodeJS.Timeout | null = null;
let isTickRunning = false;

function getUtcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getOrResetQuotaState(scope: string, now: Date = new Date()): ScopeQuotaState {
  const today = getUtcDayKey(now);
  const existing = quotaByScope.get(scope);
  if (!existing || existing.dayKey !== today) {
    const fresh: ScopeQuotaState = {
      dayKey: today,
      dailyUsed: 0,
      lastRequestAtMs: existing?.lastRequestAtMs ?? 0,
      lastPrefetchAt: existing?.lastPrefetchAt ?? null,
    };
    quotaByScope.set(scope, fresh);
    return fresh;
  }
  return existing;
}

export function normalizePrefetchConfig(settings?: IndexerSettings | null) {
  const enabled = Boolean(settings?.prefetchEnabled);
  const rawInterval = Number(settings?.prefetchIntervalSeconds);
  const intervalSeconds =
    Number.isFinite(rawInterval) && rawInterval > 0
      ? Math.max(MIN_INTERVAL_SECONDS, Math.round(rawInterval))
      : DEFAULT_INTERVAL_SECONDS;
  const rawLimit = Number(settings?.prefetchDailyLimit);
  const dailyLimit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.max(1, Math.round(rawLimit))
      : DEFAULT_DAILY_LIMIT;
  return { enabled, intervalSeconds, dailyLimit };
}

export function getPrefetchQuotaStatus(
  settings?: IndexerSettings | null,
  now: Date = new Date(),
): PrefetchQuotaStatus {
  const scope = computeIndexerScope(settings?.url);
  const state = getOrResetQuotaState(scope, now);
  const { enabled, intervalSeconds, dailyLimit } = normalizePrefetchConfig(settings);

  return {
    enabled,
    intervalSeconds,
    dailyLimit,
    dailyUsed: state.dailyUsed,
    queueSize: getPrefetchQueueSize(settings?.url),
    lastPrefetchAt: state.lastPrefetchAt,
  };
}

export function resetPrefetchQuotaStates(): void {
  quotaByScope.clear();
}

export async function runPrefetchTick(now: Date = new Date()): Promise<number> {
  if (isTickRunning) return 0;
  isTickRunning = true;

  let processedCount = 0;
  const processedScopes = new Set<string>();

  try {
    const users = getUsers();
    for (const user of users) {
      const settings = getIndexerSettings(user.id);
      if (!settings?.url || !settings.prefetchEnabled) {
        continue;
      }

      const scope = computeIndexerScope(settings.url);
      if (processedScopes.has(scope)) {
        continue;
      }

      const { intervalSeconds, dailyLimit } = normalizePrefetchConfig(settings);
      const quota = getOrResetQuotaState(scope, now);
      const nowMs = now.getTime();

      if (quota.dailyUsed >= dailyLimit) {
        continue;
      }
      if (nowMs - quota.lastRequestAtMs < intervalSeconds * 1000) {
        continue;
      }

      const wishlist = await getWishlist(user.id).catch(() => []);
      const candidate = pickNextPrefetchCandidate(settings.url, wishlist, nowMs);
      if (!candidate) {
        continue;
      }

      processedScopes.add(scope);
      quota.dailyUsed += 1;
      quota.lastRequestAtMs = nowMs;
      quota.lastPrefetchAt = now.toISOString();

      try {
        if (candidate.type === 'movie') {
          await searchMovieIndexer(user.id, candidate.tmdbId, 100, 0);
        } else {
          await searchSeriesIndexer(user.id, candidate.tmdbId, 100, 0);
        }
        processedCount += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.debug(
          `Prefetch failed for ${candidate.type}:${candidate.tmdbId} (user ${user.username}): ${message}`,
        );
      }
    }

    if (processedCount > 0) {
      emitToAllUsers('availability', {
        count: processedCount,
        updatedAt: now.toISOString(),
      });
    }
  } finally {
    isTickRunning = false;
  }

  return processedCount;
}

export function startAvailabilityPrefetcher(): void {
  if (prefetchTimer) return;
  prefetchTimer = setInterval(() => {
    void runPrefetchTick();
  }, PREFETCH_TICK_MS);
  prefetchTimer.unref();
}

export function stopAvailabilityPrefetcher(): void {
  if (prefetchTimer) {
    clearInterval(prefetchTimer);
    prefetchTimer = null;
  }
}

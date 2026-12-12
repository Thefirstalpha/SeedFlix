import { randomInt } from 'node:crypto';
import type { PrefetchQuotaStatus } from '../../common/indexer';
import type { IndexerSettings } from '../../common/settings';
import { getUsers } from './auth';
import {
  computeIndexerScope,
  getPrefetchQueueSize,
  pickNextPrefetchCandidate,
} from './availabilityCache';
import { emitToAllUsers } from './events';
import {
  getIndexerSettings,
  prefetchDeepRssPage,
  searchMovieIndexer,
  searchSeriesIndexer,
} from './indexer';
import { getWishlist } from './wishlist';

const PREFETCH_TICK_MS = 15_000;
const DEFAULT_INTERVAL_SECONDS = 60;
const MIN_INTERVAL_SECONDS = 15;
const DEFAULT_DAILY_LIMIT = 100;
const DEFAULT_MAX_RSS_PAGE = 25;
const RSS_PAGE_EXPAND_STEP = 15;
const MAX_RSS_PAGE_CAP = 100;

interface ScopeQuotaState {
  dayKey: string;
  dailyUsed: number;
  lastRequestAtMs: number;
  lastPrefetchAt: string | null;
  preferRssDeepScan: boolean;
  maxRssPageByKey: Map<string, number>;
  rssEndReachedByKey: Set<string>;
  visitedRssPagesByKey: Map<string, Set<number>>;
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
      preferRssDeepScan: existing?.preferRssDeepScan ?? true,
      maxRssPageByKey: existing?.maxRssPageByKey ?? new Map<string, number>(),
      rssEndReachedByKey: existing?.rssEndReachedByKey ?? new Set<string>(),
      visitedRssPagesByKey: existing?.visitedRssPagesByKey ?? new Map<string, Set<number>>(),
    };
    quotaByScope.set(scope, fresh);
    return fresh;
  }
  return existing;
}

export function pickRandomItem<T>(items: T[]): T {
  return items[randomInt(0, items.length)];
}

export function pickRandomRssPage(visited: Set<number>, maxPage: number): number {
  const cappedMax = Math.max(1, maxPage);
  const available: number[] = [];
  for (let p = 1; p <= cappedMax; p += 1) {
    if (!visited.has(p)) {
      available.push(p);
    }
  }
  if (available.length === 0) {
    visited.clear();
    for (let p = 1; p <= cappedMax; p += 1) {
      available.push(p);
    }
  }
  const chosen = available[randomInt(0, available.length)];
  visited.add(chosen);
  return chosen;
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

  const rawTypes = Array.isArray(settings?.prefetchMediaTypes)
    ? settings.prefetchMediaTypes.filter(
        (t): t is 'movie' | 'series' => t === 'movie' || t === 'series',
      )
    : [];
  const mediaTypes: Array<'movie' | 'series'> =
    rawTypes.length > 0 ? Array.from(new Set(rawTypes)) : ['movie', 'series'];

  const searchKeywords = Array.isArray(settings?.prefetchSearchKeywords)
    ? Array.from(new Set(settings.prefetchSearchKeywords.map((k) => k.trim()).filter(Boolean)))
    : [];

  return { enabled, intervalSeconds, dailyLimit, mediaTypes, searchKeywords };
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

      const { intervalSeconds, dailyLimit, mediaTypes, searchKeywords } =
        normalizePrefetchConfig(settings);
      const quota = getOrResetQuotaState(scope, now);
      const nowMs = now.getTime();

      if (quota.dailyUsed >= dailyLimit) {
        continue;
      }
      if (nowMs - quota.lastRequestAtMs < intervalSeconds * 1000) {
        continue;
      }

      const wishlist = await getWishlist(user.id).catch(() => []);
      // Priority 1: Wishlist items not yet cached (filtered by selected mediaTypes)
      const wishlistCandidate =
        wishlist.length > 0
          ? pickNextPrefetchCandidate(settings.url, wishlist, nowMs, {
              wishlistOnly: true,
              mediaTypes,
            })
          : null;
      const catalogCandidate =
        !wishlistCandidate && !quota.preferRssDeepScan
          ? pickNextPrefetchCandidate(settings.url, [], nowMs, { mediaTypes })
          : null;

      // Decide between wishlist (always first), deep RSS page, or catalog 1-by-1 item
      const shouldRunDeepRss = !wishlistCandidate && (quota.preferRssDeepScan || !catalogCandidate);

      processedScopes.add(scope);
      quota.dailyUsed += 1;
      quota.lastRequestAtMs = nowMs;
      quota.lastPrefetchAt = now.toISOString();

      try {
        if (shouldRunDeepRss) {
          const mediaType = pickRandomItem(mediaTypes);
          const keyword = searchKeywords.length > 0 ? pickRandomItem(searchKeywords) : undefined;
          quota.preferRssDeepScan = false;

          const bucketKey = `${mediaType}:${keyword || ''}`;
          let visited = quota.visitedRssPagesByKey.get(bucketKey);
          if (!visited) {
            visited = new Set<number>();
            quota.visitedRssPagesByKey.set(bucketKey, visited);
          }
          const maxPage = quota.maxRssPageByKey.get(bucketKey) ?? DEFAULT_MAX_RSS_PAGE;
          const page = pickRandomRssPage(visited, maxPage);

          const res = await prefetchDeepRssPage(user.id, mediaType, page, 100, keyword);
          if (res.fetched === 0 && page > 1) {
            const cappedMax = Math.max(1, page - 1);
            quota.maxRssPageByKey.set(bucketKey, cappedMax);
            quota.rssEndReachedByKey.add(bucketKey);
            console.info(
              `[Prefetch] Empty ${mediaType} RSS page ${page}${keyword ? ` (q="${keyword}")` : ''} for ${user.username}; capping max RSS page to ${cappedMax}`,
            );
          } else if (res.fetched > 0 && res.fetched < 100) {
            quota.maxRssPageByKey.set(bucketKey, page);
            quota.rssEndReachedByKey.add(bucketKey);
          } else if (
            res.fetched >= 100 &&
            maxPage < MAX_RSS_PAGE_CAP &&
            (page === maxPage ||
              (visited.size >= maxPage && !quota.rssEndReachedByKey.has(bucketKey)))
          ) {
            const nextMax = Math.min(MAX_RSS_PAGE_CAP, maxPage + RSS_PAGE_EXPAND_STEP);
            quota.maxRssPageByKey.set(bucketKey, nextMax);
            quota.rssEndReachedByKey.delete(bucketKey);
            console.info(
              `[Prefetch] Full ${mediaType} RSS page ${page}${keyword ? ` (q="${keyword}")` : ''} for ${user.username}; expanding max RSS page to ${nextMax}`,
            );
          }
          const queryPart = keyword ? `, q="${keyword}"` : '';
          console.info(
            `[Prefetch] Deep RSS (${mediaType}${queryPart}, page=${page}, offset=${page * 100}) for ${user.username}: ${res.fetched} fetched, ${res.persisted} cached (${quota.dailyUsed}/${dailyLimit} today)`,
          );
          processedCount += Math.max(1, res.persisted);
        } else {
          const candidate = wishlistCandidate || catalogCandidate;
          if (!candidate) {
            quota.dailyUsed = Math.max(0, quota.dailyUsed - 1);
            continue;
          }
          if (!wishlistCandidate) {
            quota.preferRssDeepScan = true;
          }
          if (candidate.type === 'movie') {
            await searchMovieIndexer(user.id, candidate.tmdbId, 100, 0);
          } else {
            await searchSeriesIndexer(user.id, candidate.tmdbId, 100, 0);
          }
          const sourceLabel = wishlistCandidate ? 'wishlist' : 'catalog';
          console.info(
            `[Prefetch] Checked ${sourceLabel} ${candidate.type}:${candidate.tmdbId} for ${user.username} (${quota.dailyUsed}/${dailyLimit} today)`,
          );
          processedCount += 1;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[Prefetch] Tick failed for user ${user.username}: ${message}`);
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
  console.info(
    `[Prefetch] Background availability prefetcher started (tick every ${PREFETCH_TICK_MS / 1000}s)`,
  );
  prefetchTimer = setInterval(() => {
    void runPrefetchTick();
  }, PREFETCH_TICK_MS);
  prefetchTimer.unref();
}

export function stopAvailabilityPrefetcher(): void {
  if (prefetchTimer) {
    clearInterval(prefetchTimer);
    prefetchTimer = null;
    console.info('[Prefetch] Background availability prefetcher stopped');
  }
}

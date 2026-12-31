import { Request, Response, NextFunction } from 'express';

interface CacheEntry {
  data: unknown;
  expire: number;
}

export const cacheStore = new Map<string, CacheEntry>();

export function generateCacheKey(req: Pick<Request, 'path' | 'query' | 'body'>): string {
  const query =
    req.query && typeof req.query === 'object'
      ? { ...(req.query as Record<string, unknown>) }
      : req.query;
  if (query && typeof query === 'object' && 'refresh' in query) {
    delete query.refresh;
  }
  const key = req.path + JSON.stringify(query) + JSON.stringify(req.body);
  return key;
}

// ttl is in seconds, default is 60 seconds
export function cache(ttl: number = 60) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = generateCacheKey(req);
    const forceRefresh = req.query?.refresh === 'true' || req.query?.refresh === '1';

    if (!forceRefresh) {
      const cached = cacheStore.get(key);
      if (cached && cached.expire > Date.now()) {
        return res.json(cached.data);
      }
    }

    const originalJson = res.json.bind(res);

    res.json = (body: unknown) => {
      const status = res.statusCode;

      // Cache uniquement si status 2xx
      if (status >= 200 && status < 300) {
        cacheStore.set(key, {
          data: body,
          expire: Date.now() + ttl * 1000,
        });
      }

      return originalJson(body);
    };

    next();
  };
}

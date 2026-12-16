interface CacheEntry<T> {
  data: T;
  expiresAt: number;
  storedAt: number;
}

const DEFAULT_TTL_MS = 30_000;
const MAX_ENTRIES = 80;

const cache = new Map<string, CacheEntry<unknown>>();

export function getCached<T>(key: string): { data: T; fresh: boolean } | null {
  const entry = cache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  // Touch entry for simple LRU ordering
  cache.delete(key);
  cache.set(key, entry);
  return {
    data: entry.data,
    fresh: Date.now() < entry.expiresAt,
  };
}

export function setCached<T>(key: string, data: T, ttlMs = DEFAULT_TTL_MS): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  const now = Date.now();
  cache.set(key, {
    data,
    storedAt: now,
    expiresAt: now + ttlMs,
  });
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const key of Array.from(cache.keys())) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
    }
  }
}

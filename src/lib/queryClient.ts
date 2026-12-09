import { QueryClient } from '@tanstack/query-core';

const CACHE_PREFIX = 'mp_tq_v1:';

export const marketplaceQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 120_000, // 2 minutes fresh
      gcTime: 900_000, // 15 minutes in-memory
      retry: 1,
    },
  },
});

export function readPersistedCache<T>(key: string, maxAgeMs: number): T | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { ts: number; data: T };
    if (Date.now() - parsed.ts > maxAgeMs) return undefined;
    return parsed.data;
  } catch {
    return undefined;
  }
}

export function writePersistedCache<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // ignore quota errors
  }
}

export function clearPersistedCache(prefix = ''): void {
  if (typeof window === 'undefined') return;
  try {
    const fullPrefix = `${CACHE_PREFIX}${prefix}`;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

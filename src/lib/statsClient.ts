import type { WeeklyDownloadPoint } from '../data/registry';
import {
  clearPersistedCache,
  marketplaceQueryClient,
  readPersistedCache,
  writePersistedCache,
} from './queryClient';

export interface LivePackageStats {
  readonly total: number;
  readonly weekly: readonly WeeklyDownloadPoint[];
}

interface AllStatsResponse {
  readonly stats: Record<string, LivePackageStats>;
}

interface SingleStatsResponse {
  readonly slug: string;
  readonly stats: LivePackageStats;
}

const DEFAULT_API_BASE = 'https://marketplace-api.codefaraaz.workers.dev';

export function getApiBaseUrl(): string {
  const configured = import.meta.env.PUBLIC_API_BASE_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return DEFAULT_API_BASE;
}

export async function fetchAllPackageStats(): Promise<Record<string, LivePackageStats> | null> {
  const cached = readPersistedCache<Record<string, LivePackageStats>>('stats:all', 60_000);
  if (cached) return cached;

  try {
    return await marketplaceQueryClient.fetchQuery({
      queryKey: ['stats', 'all'],
      staleTime: 60_000,
      queryFn: async () => {
        const res = await fetch(`${getApiBaseUrl()}/api/stats`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Stats fetch failed');
        const data = (await res.json()) as AllStatsResponse;
        const stats = data.stats ?? {};
        writePersistedCache('stats:all', stats);
        return stats;
      },
    });
  } catch {
    return null;
  }
}

export async function recordPackageDownload(slug: string): Promise<LivePackageStats | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/stats/${encodeURIComponent(slug)}/download`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as SingleStatsResponse;
    clearPersistedCache('stats:');
    clearPersistedCache('projects:');
    await marketplaceQueryClient.invalidateQueries({ queryKey: ['stats'] });
    return data.stats ?? null;
  } catch {
    return null;
  }
}

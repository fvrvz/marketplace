import { getApiBaseUrl } from './statsClient';
import {
  clearPersistedCache,
  marketplaceQueryClient,
  readPersistedCache,
  writePersistedCache,
} from './queryClient';

export interface InstallMethodDto {
  readonly label: string;
  readonly command: string;
}

export interface LiveProjectDto {
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly customDescription: string;
  readonly descriptionSource: 'github' | 'custom';
  readonly category: 'package' | 'ui-kit' | 'saas' | 'app';
  readonly ecosystem: string;
  readonly language: string;
  readonly version: string;
  readonly license: string;
  readonly status: 'stable' | 'beta' | 'coming-soon';
  readonly isPrivate: boolean;
  readonly featured: boolean;
  readonly accentColor: string;
  readonly installMethods: readonly InstallMethodDto[];
  readonly quickStart: string;
  readonly features: readonly string[];
  readonly tags: readonly string[];
  readonly links: {
    readonly landingPage?: string;
    readonly github: string;
    readonly docs?: string;
  };
  readonly visuals: {
    readonly primary: string;
    readonly fallback: string;
  };
  readonly github: {
    readonly repo: string | null;
    readonly stars: number;
    readonly forks: number;
    readonly latestTag: string | null;
    readonly defaultBranch: string;
  };
  readonly stats: {
    readonly total: number;
    readonly weekly: readonly { readonly week: string; readonly count: number }[];
  };
  readonly deletedAt?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AuditLogItem {
  readonly id: number;
  readonly actor: string;
  readonly action: string;
  readonly targetSlug: string;
  readonly details: string;
  readonly createdAt: string;
}

export interface AnalyticsSummaryResponse {
  readonly realtime: {
    readonly activeVisitors: number;
    readonly sessions: readonly {
      readonly path: string;
      readonly referrer: string;
      readonly secondsAgo: number;
    }[];
  };
  readonly today: {
    readonly pageViews: number;
    readonly uniqueVisitors: number;
  };
  readonly daily: readonly {
    readonly date: string;
    readonly pageViews: number;
    readonly uniqueVisitors: number;
  }[];
  readonly weekly: readonly {
    readonly week: string;
    readonly visitors: number;
    readonly pageViews: number;
    readonly downloads: number;
  }[];
  readonly topPackages: readonly {
    readonly slug: string;
    readonly downloads: number;
  }[];
  readonly topCountries?: readonly {
    readonly country: string;
    readonly views: number;
  }[];
  readonly topReferrers?: readonly {
    readonly referrer: string;
    readonly views: number;
  }[];
}

export interface ServiceHealthItem {
  readonly name: string;
  readonly url: string;
  readonly ok: boolean;
  readonly status: number;
  readonly latencyMs: number;
}

export interface ContactMessageItem {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly subject: string;
  readonly message: string;
  readonly createdAt: string;
}

export function parseGithubRepo(githubUrl: string): string | null {
  try {
    const url = new URL(githubUrl.trim());
    if (!url.hostname.endsWith('github.com')) return null;
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) return null;
    return `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`;
  } catch {
    return null;
  }
}

export interface PaginationMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface ProjectQueryOptions {
  readonly page?: number;
  readonly limit?: number;
  readonly q?: string;
  readonly category?: string;
  readonly status?: string;
  readonly includeDeleted?: boolean;
}

export function buildDynamicVisuals(
  slug: string,
  landingPage: string | undefined,
  _githubUrl?: string,
): { primary: string; fallback: string } {
  const previewSvg = `${getApiBaseUrl()}/api/projects/${encodeURIComponent(slug)}/preview.svg`;
  const cleanLanding = landingPage?.trim();
  if (cleanLanding && /^https?:\/\//i.test(cleanLanding)) {
    return {
      primary: `https://s0.wp.com/mshots/v1/${encodeURIComponent(cleanLanding)}?w=1200&h=750`,
      fallback: previewSvg,
    };
  }
  return { primary: previewSvg, fallback: '/favicon.svg' };
}

function adminHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
  };
  if (token?.trim()) {
    headers['Authorization'] = `Bearer ${token.trim()}`;
  }
  return headers;
}

function buildQueryString(opts: ProjectQueryOptions = {}): string {
  const params = new URLSearchParams();
  if (opts.page) params.set('page', String(opts.page));
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.q?.trim()) params.set('q', opts.q.trim());
  if (opts.category && opts.category !== 'all') params.set('category', opts.category);
  if (opts.status && opts.status !== 'all') params.set('status', opts.status);
  if (opts.includeDeleted) params.set('includeDeleted', '1');
  const s = params.toString();
  return s ? `?${s}` : '';
}

export async function fetchProjects(
  opts: ProjectQueryOptions = {},
): Promise<{ projects: LiveProjectDto[]; pagination: PaginationMeta } | null> {
  const qs = buildQueryString(opts);
  const cacheKey = `projects:list:${qs || 'default'}`;
  const persisted = readPersistedCache<{ projects: LiveProjectDto[]; pagination: PaginationMeta }>(
    cacheKey,
    180_000,
  );
  if (persisted) return persisted;

  try {
    return await marketplaceQueryClient.fetchQuery({
      queryKey: ['projects', 'list', qs],
      staleTime: 180_000,
      queryFn: async () => {
        const res = await fetch(`${getApiBaseUrl()}/api/projects${qs}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Projects fetch failed');
        const data = (await res.json()) as { projects?: LiveProjectDto[]; pagination?: PaginationMeta };
        const result = {
          projects: data.projects ?? [],
          pagination: data.pagination ?? { page: 1, limit: 50, total: (data.projects ?? []).length, totalPages: 1 },
        };
        writePersistedCache(cacheKey, result);
        return result;
      },
    });
  } catch {
    return null;
  }
}

export async function fetchProjectDetail(
  slug: string,
  refresh = false,
): Promise<{ project: LiveProjectDto; readmeMarkdown: string | null } | null> {
  const cacheKey = `projects:detail:${slug}`;
  if (!refresh) {
    const persisted = readPersistedCache<{ project: LiveProjectDto; readmeMarkdown: string | null }>(
      cacheKey,
      300_000,
    );
    if (persisted) return persisted;
  }

  try {
    if (refresh) {
      await marketplaceQueryClient.invalidateQueries({ queryKey: ['projects', 'detail', slug] });
    }
    return await marketplaceQueryClient.fetchQuery({
      queryKey: ['projects', 'detail', slug],
      staleTime: refresh ? 0 : 300_000,
      queryFn: async () => {
        const qs = refresh ? '?refresh=1' : '';
        const res = await fetch(`${getApiBaseUrl()}/api/projects/${encodeURIComponent(slug)}${qs}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Project detail fetch failed');
        const data = (await res.json()) as { project: LiveProjectDto; readmeMarkdown: string | null };
        writePersistedCache(cacheKey, data);
        return data;
      },
    });
  } catch {
    return null;
  }
}

export async function checkAdminSession(
  token?: string,
): Promise<{ ok: boolean; email?: string; method?: string }> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/me`, {
      headers: adminHeaders(token),
      credentials: 'include',
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { ok?: boolean; admin?: { email?: string; method?: string } };
    return { ok: Boolean(data.ok), email: data.admin?.email, method: data.admin?.method };
  } catch {
    return { ok: false };
  }
}

export async function fetchAnalyticsSummary(token?: string): Promise<AnalyticsSummaryResponse | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/analytics/summary`, {
      headers: adminHeaders(token),
      credentials: 'include',
    });
    if (!res.ok) return null;
    return (await res.json()) as AnalyticsSummaryResponse;
  } catch {
    return null;
  }
}

export async function fetchAdminProjects(
  opts: ProjectQueryOptions = {},
  token?: string,
): Promise<{ projects: LiveProjectDto[]; pagination: PaginationMeta } | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/projects${buildQueryString(opts)}`, {
      headers: adminHeaders(token),
      credentials: 'include',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { projects?: LiveProjectDto[]; pagination?: PaginationMeta };
    return {
      projects: data.projects ?? [],
      pagination: data.pagination ?? { page: 1, limit: 10, total: (data.projects ?? []).length, totalPages: 1 },
    };
  } catch {
    return null;
  }
}

export async function upsertAdminProject(
  payload: Record<string, unknown>,
  token?: string,
): Promise<{ ok: boolean; error?: string; project?: LiveProjectDto }> {
  const res = await fetch(`${getApiBaseUrl()}/api/admin/projects`, {
    method: 'POST',
    headers: adminHeaders(token),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string; project?: LiveProjectDto };
  if (res.ok && data.ok) {
    clearPersistedCache('projects:');
    await marketplaceQueryClient.invalidateQueries({ queryKey: ['projects'] });
  }
  return { ok: res.ok && Boolean(data.ok), error: data.error, project: data.project };
}

export async function syncAdminProject(slug: string, token?: string): Promise<boolean> {
  const res = await fetch(`${getApiBaseUrl()}/api/admin/projects/${encodeURIComponent(slug)}/sync`, {
    method: 'POST',
    headers: adminHeaders(token),
    credentials: 'include',
  });
  if (res.ok) {
    clearPersistedCache('projects:');
    await marketplaceQueryClient.invalidateQueries({ queryKey: ['projects'] });
  }
  return res.ok;
}

export async function deleteAdminProject(
  slug: string,
  token?: string,
  permanent = false,
): Promise<boolean> {
  const qs = permanent ? '?permanent=1' : '';
  const res = await fetch(`${getApiBaseUrl()}/api/admin/projects/${encodeURIComponent(slug)}${qs}`, {
    method: 'DELETE',
    headers: adminHeaders(token),
    credentials: 'include',
  });
  if (res.ok) {
    clearPersistedCache('projects:');
    await marketplaceQueryClient.invalidateQueries({ queryKey: ['projects'] });
  }
  return res.ok;
}

export async function restoreAdminProject(slug: string, token?: string): Promise<boolean> {
  const res = await fetch(`${getApiBaseUrl()}/api/admin/projects/${encodeURIComponent(slug)}/restore`, {
    method: 'POST',
    headers: adminHeaders(token),
    credentials: 'include',
  });
  if (res.ok) {
    clearPersistedCache('projects:');
    await marketplaceQueryClient.invalidateQueries({ queryKey: ['projects'] });
  }
  return res.ok;
}

export async function fetchAuditLogs(token?: string): Promise<AuditLogItem[]> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/audit-logs`, {
      headers: adminHeaders(token),
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { logs?: AuditLogItem[] };
    return data.logs ?? [];
  } catch {
    return [];
  }
}

export async function fetchAdminMessages(token?: string): Promise<ContactMessageItem[]> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/messages`, {
      headers: adminHeaders(token),
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { messages?: ContactMessageItem[] };
    return data.messages ?? [];
  } catch {
    return [];
  }
}

export async function fetchServiceHealth(token?: string): Promise<ServiceHealthItem[]> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/health-check`, {
      headers: adminHeaders(token),
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { services?: ServiceHealthItem[] };
    return data.services ?? [];
  } catch {
    return [];
  }
}

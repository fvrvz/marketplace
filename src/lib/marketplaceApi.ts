import { getApiBaseUrl } from './statsClient';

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
  readonly createdAt: string;
  readonly updatedAt: string;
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

export function buildDynamicVisuals(
  landingPage: string | undefined,
  githubUrl: string,
): { primary: string; fallback: string } {
  const repo = parseGithubRepo(githubUrl);
  const ghOg = repo ? `https://opengraph.githubassets.com/1/${repo}` : '/favicon.svg';
  const cleanLanding = landingPage?.trim();
  if (cleanLanding && /^https?:\/\//i.test(cleanLanding)) {
    return {
      primary: `https://s0.wp.com/mshots/v1/${encodeURIComponent(cleanLanding)}?w=1200&h=750`,
      fallback: ghOg,
    };
  }
  return { primary: ghOg, fallback: '/favicon.svg' };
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

export async function fetchProjects(): Promise<LiveProjectDto[] | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/projects`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { projects?: LiveProjectDto[] };
    return data.projects ?? null;
  } catch {
    return null;
  }
}

export async function fetchProjectDetail(
  slug: string,
  refresh = false,
): Promise<{ project: LiveProjectDto; readmeMarkdown: string | null } | null> {
  try {
    const qs = refresh ? '?refresh=1' : '';
    const res = await fetch(`${getApiBaseUrl()}/api/projects/${encodeURIComponent(slug)}${qs}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as { project: LiveProjectDto; readmeMarkdown: string | null };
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

export async function fetchAdminProjects(token?: string): Promise<LiveProjectDto[] | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/projects`, {
      headers: adminHeaders(token),
      credentials: 'include',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { projects?: LiveProjectDto[] };
    return data.projects ?? null;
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
  return { ok: res.ok && Boolean(data.ok), error: data.error, project: data.project };
}

export async function syncAdminProject(slug: string, token?: string): Promise<boolean> {
  const res = await fetch(`${getApiBaseUrl()}/api/admin/projects/${encodeURIComponent(slug)}/sync`, {
    method: 'POST',
    headers: adminHeaders(token),
    credentials: 'include',
  });
  return res.ok;
}

export async function deleteAdminProject(slug: string, token?: string): Promise<boolean> {
  const res = await fetch(`${getApiBaseUrl()}/api/admin/projects/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
    headers: adminHeaders(token),
    credentials: 'include',
  });
  return res.ok;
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

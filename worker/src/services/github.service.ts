import { eq } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import { githubCache } from '../db/schema';
import type { VisualUrls } from '../types';

const CACHE_TTL_MS = 3_600_000; // 1 hour

export interface GithubRepoData {
  readonly repo: string;
  readonly description: string | null;
  readonly stars: number;
  readonly forks: number;
  readonly latestTag: string | null;
  readonly language: string | null;
  readonly license: string | null;
  readonly readmeMarkdown: string | null;
  readonly defaultBranch: string;
  readonly fetchedAt: number;
}

export function parseGithubRepo(githubUrl: string): string | null {
  try {
    const url = new URL(githubUrl.trim());
    if (!url.hostname.endsWith('github.com')) return null;
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    return `${owner}/${repo}`;
  } catch {
    return null;
  }
}

export function buildVisualUrls(landingPage: string | null | undefined, githubUrl: string): VisualUrls {
  const repo = parseGithubRepo(githubUrl);
  const ghOg = repo ? `https://opengraph.githubassets.com/1/${repo}` : '/favicon.svg';
  const cleanLanding = landingPage?.trim();
  if (cleanLanding && /^https?:\/\//i.test(cleanLanding)) {
    return {
      primary: `https://s0.wp.com/mshots/v1/${encodeURIComponent(cleanLanding)}?w=1200&h=750`,
      fallback: ghOg,
    };
  }
  return {
    primary: ghOg,
    fallback: '/favicon.svg',
  };
}

function buildHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'fvrvz-marketplace-api/2.0',
    'Accept': 'application/vnd.github+json',
  };
  if (token?.trim()) {
    headers['Authorization'] = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function getGithubRepoData(
  db: DrizzleD1Database<typeof schema>,
  githubUrl: string,
  githubToken?: string,
  forceRefresh = false,
): Promise<GithubRepoData | null> {
  const repo = parseGithubRepo(githubUrl);
  if (!repo) return null;

  const existing = await db.select().from(githubCache).where(eq(githubCache.repo, repo)).get();
  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < CACHE_TTL_MS) {
    return {
      repo: existing.repo,
      description: existing.description,
      stars: existing.stars,
      forks: existing.forks,
      latestTag: existing.latestTag,
      language: existing.language,
      license: existing.license,
      readmeMarkdown: existing.readmeMarkdown,
      defaultBranch: existing.defaultBranch,
      fetchedAt: existing.fetchedAt,
    };
  }

  const headers = buildHeaders(githubToken);
  try {
    const repoRes = await fetch(`https://api.github.com/repos/${repo}`, { headers });
    if (!repoRes.ok) {
      return existing
        ? {
            repo: existing.repo,
            description: existing.description,
            stars: existing.stars,
            forks: existing.forks,
            latestTag: existing.latestTag,
            language: existing.language,
            license: existing.license,
            readmeMarkdown: existing.readmeMarkdown,
            defaultBranch: existing.defaultBranch,
            fetchedAt: existing.fetchedAt,
          }
        : null;
    }

    const repoJson = (await repoRes.json()) as {
      description?: string | null;
      stargazers_count?: number;
      forks_count?: number;
      language?: string | null;
      default_branch?: string;
      license?: { spdx_id?: string | null } | null;
    };

    const defaultBranch = repoJson.default_branch || 'main';
    const [releaseRes, readmeRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers }).catch(() => null),
      fetch(`https://raw.githubusercontent.com/${repo}/${defaultBranch}/README.md`, {
        headers: { 'User-Agent': 'fvrvz-marketplace-api/2.0' },
      }).catch(() => null),
    ]);

    let latestTag: string | null = existing?.latestTag ?? null;
    if (releaseRes && releaseRes.ok) {
      const relJson = (await releaseRes.json()) as { tag_name?: string | null };
      latestTag = relJson.tag_name ?? latestTag;
    }

    let readmeMarkdown: string | null = existing?.readmeMarkdown ?? null;
    if (readmeRes && readmeRes.ok) {
      readmeMarkdown = await readmeRes.text();
    }

    const now = Date.now();
    const record: GithubRepoData = {
      repo,
      description: repoJson.description?.trim() || null,
      stars: repoJson.stargazers_count ?? 0,
      forks: repoJson.forks_count ?? 0,
      latestTag,
      language: repoJson.language ?? null,
      license: repoJson.license?.spdx_id ?? null,
      readmeMarkdown,
      defaultBranch,
      fetchedAt: now,
    };

    await db
      .insert(githubCache)
      .values(record)
      .onConflictDoUpdate({
        target: githubCache.repo,
        set: {
          description: record.description,
          stars: record.stars,
          forks: record.forks,
          latestTag: record.latestTag,
          language: record.language,
          license: record.license,
          readmeMarkdown: record.readmeMarkdown,
          defaultBranch: record.defaultBranch,
          fetchedAt: record.fetchedAt,
        },
      });

    return record;
  } catch {
    return existing
      ? {
          repo: existing.repo,
          description: existing.description,
          stars: existing.stars,
          forks: existing.forks,
          latestTag: existing.latestTag,
          language: existing.language,
          license: existing.license,
          readmeMarkdown: existing.readmeMarkdown,
          defaultBranch: existing.defaultBranch,
          fetchedAt: existing.fetchedAt,
        }
      : null;
  }
}

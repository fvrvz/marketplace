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

export function buildVisualUrls(
  slug: string,
  _landingPage: string | null | undefined,
  apiBase = 'https://marketplace-api.codefaraaz.workers.dev',
): VisualUrls {
  const previewSvg = `${apiBase}/api/projects/${encodeURIComponent(slug)}/preview.svg`;
  return {
    primary: previewSvg,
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

async function fetchReadmeRaw(repo: string, preferredBranch?: string): Promise<{ markdown: string; branch: string } | null> {
  const branches = Array.from(new Set([preferredBranch, 'main', 'master'].filter(Boolean) as string[]));
  const filenames = ['README.md', 'readme.md', 'Readme.md'];

  for (const branch of branches) {
    for (const file of filenames) {
      try {
        const res = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/${file}`, {
          headers: { 'User-Agent': 'fvrvz-marketplace-api/2.0' },
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          const text = await res.text();
          if (text.trim().length > 0) {
            return { markdown: text, branch };
          }
        }
      } catch {
        // try next branch/filename
      }
    }
  }
  return null;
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
  if (!forceRefresh && existing && existing.readmeMarkdown && Date.now() - existing.fetchedAt < CACHE_TTL_MS) {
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
  let description = existing?.description ?? null;
  let stars = existing?.stars ?? 0;
  let forks = existing?.forks ?? 0;
  let language = existing?.language ?? null;
  let license = existing?.license ?? null;
  let defaultBranch = existing?.defaultBranch ?? 'main';
  let latestTag = existing?.latestTag ?? null;

  try {
    const repoRes = await fetch(`https://api.github.com/repos/${repo}`, {
      headers,
      signal: AbortSignal.timeout(3500),
    });
    if (repoRes.ok) {
      const repoJson = (await repoRes.json()) as {
        description?: string | null;
        stargazers_count?: number;
        forks_count?: number;
        language?: string | null;
        default_branch?: string;
        license?: { spdx_id?: string | null } | null;
      };
      description = repoJson.description?.trim() || description;
      stars = repoJson.stargazers_count ?? stars;
      forks = repoJson.forks_count ?? forks;
      language = repoJson.language ?? language;
      license = repoJson.license?.spdx_id ?? license;
      defaultBranch = repoJson.default_branch || defaultBranch;

      const relRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers,
        signal: AbortSignal.timeout(3000),
      }).catch(() => null);
      if (relRes && relRes.ok) {
        const relJson = (await relRes.json()) as { tag_name?: string | null };
        latestTag = relJson.tag_name ?? latestTag;
      }
    }
  } catch {
    // GitHub REST API may be rate-limited; raw README fetch still runs below
  }

  // Always fetch README independently from raw.githubusercontent.com (not subject to 60/hr API limit)
  let readmeMarkdown = existing?.readmeMarkdown ?? null;
  const rawReadme = await fetchReadmeRaw(repo, defaultBranch);
  if (rawReadme) {
    readmeMarkdown = rawReadme.markdown;
    defaultBranch = rawReadme.branch;
  }

  const now = Date.now();
  const record: GithubRepoData = {
    repo,
    description,
    stars,
    forks,
    latestTag,
    language,
    license,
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
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderProjectPreviewSvg(params: {
  readonly name: string;
  readonly tagline: string;
  readonly category: string;
  readonly language: string;
  readonly version: string;
  readonly accentColor: string;
  readonly stars: number;
  readonly landingPage?: string | null;
}): string {
  const accent = /^#[0-9a-fA-F]{6}$/.test(params.accentColor) ? params.accentColor : '#3b82f6';
  const name = escapeXml(params.name.slice(0, 36));
  const tagline = escapeXml(params.tagline.slice(0, 74));
  const category = escapeXml(params.category.toUpperCase());
  const language = escapeXml(params.language.slice(0, 24));
  const version = escapeXml(`v${params.version}`);
  const starsText = params.stars > 0 ? `★ ${params.stars}` : 'fvrvz.market';
  const hostLabel = params.landingPage
    ? escapeXml(params.landingPage.replace(/^https?:\/\//i, '').replace(/\/+$/, '').slice(0, 48))
    : '';

  const topBar = hostLabel
    ? `<rect x="84" y="64" width="1032" height="52" rx="14" fill="#18181b" stroke="#27272a"/>
       <circle cx="114" cy="90" r="6" fill="#ef4444"/><circle cx="136" cy="90" r="6" fill="#f59e0b"/><circle cx="158" cy="90" r="6" fill="#10b981"/>
       <text x="600" y="96" text-anchor="middle" fill="#a1a1aa" font-family="JetBrains Mono, ui-monospace, monospace" font-size="18">${hostLabel}</text>
       <rect x="960" y="75" width="136" height="30" rx="15" fill="#10b981" fill-opacity="0.16" stroke="#10b981" stroke-opacity="0.45"/>
       <text x="1028" y="95" text-anchor="middle" fill="#34d399" font-family="Inter, system-ui, sans-serif" font-size="14" font-weight="700">LIVE</text>`
    : `<rect x="84" y="88" width="170" height="40" rx="20" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-opacity="0.5"/>
       <text x="169" y="114" text-anchor="middle" fill="#e4e4e7" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="700" letter-spacing="1.2">${category}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 750" width="1200" height="750" role="img" aria-label="${name}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#09090b"/>
      <stop offset="100%" stop-color="#111827"/>
    </linearGradient>
    <radialGradient id="glow" cx="85%" cy="18%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="750" fill="url(#bg)"/>
  <rect width="1200" height="750" fill="url(#glow)"/>
  <g stroke="#ffffff" stroke-opacity="0.04" stroke-width="1">
    <line x1="0" y1="150" x2="1200" y2="150"/><line x1="0" y1="300" x2="1200" y2="300"/>
    <line x1="0" y1="450" x2="1200" y2="450"/><line x1="0" y1="600" x2="1200" y2="600"/>
    <line x1="240" y1="0" x2="240" y2="750"/><line x1="480" y1="0" x2="480" y2="750"/>
    <line x1="720" y1="0" x2="720" y2="750"/><line x1="960" y1="0" x2="960" y2="750"/>
  </g>
  ${topBar}
  <text x="84" y="295" fill="#fafafa" font-family="Inter, system-ui, sans-serif" font-size="72" font-weight="800" letter-spacing="-2">${name}</text>
  <text x="84" y="365" fill="#a1a1aa" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="500">${tagline}</text>
  <rect x="84" y="575" width="1032" height="1" fill="#27272a"/>
  <text x="84" y="640" fill="#d4d4d8" font-family="JetBrains Mono, ui-monospace, monospace" font-size="24" font-weight="600">${language}  ·  ${version}</text>
  <text x="1116" y="640" text-anchor="end" fill="${accent}" font-family="JetBrains Mono, ui-monospace, monospace" font-size="24" font-weight="700">${escapeXml(starsText)}</text>
</svg>`;
}

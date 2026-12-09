import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import { githubCache, packageStats, projects, weeklyDownloads } from '../db/schema';
import type { InstallMethodDto, ProjectDto } from '../types';
import { buildVisualUrls, getGithubRepoData, parseGithubRepo } from './github.service';

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface ProjectQueryParams {
  readonly page?: number;
  readonly limit?: number;
  readonly q?: string;
  readonly category?: string;
  readonly status?: string;
  readonly includeDeleted?: boolean;
}

export interface PaginatedProjectsResult {
  readonly projects: ProjectDto[];
  readonly pagination: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export async function listProjects(
  db: DrizzleD1Database<typeof schema>,
  query: ProjectQueryParams = {},
): Promise<PaginatedProjectsResult> {
  const [projectRows, statRows, weeklyRows, ghRows] = await Promise.all([
    query.includeDeleted
      ? db.select().from(projects).orderBy(desc(projects.featured), asc(projects.name))
      : db.select().from(projects).where(isNull(projects.deletedAt)).orderBy(desc(projects.featured), asc(projects.name)),
    db.select().from(packageStats),
    db.select().from(weeklyDownloads).orderBy(asc(weeklyDownloads.weekStart)),
    db.select().from(githubCache),
  ]);

  const statMap = new Map(statRows.map((s) => [s.slug, s.totalDownloads]));
  const weeklyMap = new Map<string, Array<{ week: string; count: number }>>();
  for (const w of weeklyRows) {
    const arr = weeklyMap.get(w.slug) ?? [];
    arr.push({ week: w.weekStart, count: w.downloads });
    weeklyMap.set(w.slug, arr);
  }
  const ghMap = new Map(ghRows.map((g) => [g.repo, g]));

  const allMapped: ProjectDto[] = projectRows.map((row) => {
    const repo = parseGithubRepo(row.githubUrl);
    const gh = repo ? ghMap.get(repo) : undefined;
    const ghDesc = gh?.description?.trim();
    const resolvedDescription = ghDesc || row.description;

    return {
      slug: row.slug,
      name: row.name,
      tagline: row.tagline,
      description: resolvedDescription,
      customDescription: row.description,
      descriptionSource: ghDesc ? 'github' : 'custom',
      category: row.category as ProjectDto['category'],
      ecosystem: row.ecosystem,
      language: row.language,
      version: gh?.latestTag?.replace(/^v/i, '') || row.version,
      license: gh?.license && gh.license !== 'NOASSERTION' ? gh.license : row.license,
      status: row.status as ProjectDto['status'],
      isPrivate: row.isPrivate === 1,
      featured: row.featured === 1,
      accentColor: row.accentColor,
      installMethods: safeParseJson<InstallMethodDto[]>(row.installMethodsJson, []),
      quickStart: row.quickStart,
      features: safeParseJson<string[]>(row.featuresJson, []),
      tags: safeParseJson<string[]>(row.tagsJson, []),
      links: {
        ...(row.landingPage ? { landingPage: row.landingPage } : {}),
        github: row.githubUrl,
        ...(row.docsUrl ? { docs: row.docsUrl } : {}),
      },
      visuals: buildVisualUrls(row.slug, row.landingPage),
      github: {
        repo,
        stars: gh?.stars ?? 0,
        forks: gh?.forks ?? 0,
        latestTag: gh?.latestTag ?? null,
        defaultBranch: gh?.defaultBranch ?? 'main',
      },
      stats: {
        total: statMap.get(row.slug) ?? 0,
        weekly: weeklyMap.get(row.slug) ?? [],
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt ?? null,
    };
  });

  const q = query.q?.trim().toLowerCase() ?? '';
  const category = query.category?.trim().toLowerCase() ?? '';
  const status = query.status?.trim().toLowerCase() ?? '';

  const filtered = allMapped.filter((p) => {
    if (category && category !== 'all' && p.category.toLowerCase() !== category) return false;
    if (status && status !== 'all' && p.status.toLowerCase() !== status) return false;
    if (q) {
      const hay = `${p.slug} ${p.name} ${p.tagline} ${p.language} ${p.ecosystem} ${p.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const limit = Math.min(Math.max(1, query.limit ?? 50), 100);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(Math.max(1, query.page ?? 1), totalPages);
  const offset = (page - 1) * limit;

  return {
    projects: filtered.slice(offset, offset + limit),
    pagination: { page, limit, total, totalPages },
  };
}

export async function getProjectDetail(
  db: DrizzleD1Database<typeof schema>,
  slug: string,
  githubToken?: string,
  forceRefresh = false,
): Promise<{ project: ProjectDto; readmeMarkdown: string | null } | null> {
  const row = await db
    .select()
    .from(projects)
    .where(and(eq(projects.slug, slug), isNull(projects.deletedAt)))
    .get();
  if (!row) return null;

  const [statRow, weeklyRows, gh] = await Promise.all([
    db.select().from(packageStats).where(eq(packageStats.slug, slug)).get(),
    db
      .select()
      .from(weeklyDownloads)
      .where(eq(weeklyDownloads.slug, slug))
      .orderBy(asc(weeklyDownloads.weekStart)),
    getGithubRepoData(db, row.githubUrl, githubToken, forceRefresh),
  ]);

  const repo = parseGithubRepo(row.githubUrl);
  const ghDesc = gh?.description?.trim();
  const resolvedDescription = ghDesc || row.description;

  return {
    project: {
      slug: row.slug,
      name: row.name,
      tagline: row.tagline,
      description: resolvedDescription,
      customDescription: row.description,
      descriptionSource: ghDesc ? 'github' : 'custom',
      category: row.category as ProjectDto['category'],
      ecosystem: row.ecosystem,
      language: row.language,
      version: gh?.latestTag?.replace(/^v/i, '') || row.version,
      license: gh?.license && gh.license !== 'NOASSERTION' ? gh.license : row.license,
      status: row.status as ProjectDto['status'],
      isPrivate: row.isPrivate === 1,
      featured: row.featured === 1,
      accentColor: row.accentColor,
      installMethods: safeParseJson<InstallMethodDto[]>(row.installMethodsJson, []),
      quickStart: row.quickStart,
      features: safeParseJson<string[]>(row.featuresJson, []),
      tags: safeParseJson<string[]>(row.tagsJson, []),
      links: {
        ...(row.landingPage ? { landingPage: row.landingPage } : {}),
        github: row.githubUrl,
        ...(row.docsUrl ? { docs: row.docsUrl } : {}),
      },
      visuals: buildVisualUrls(row.slug, row.landingPage),
      github: {
        repo,
        stars: gh?.stars ?? 0,
        forks: gh?.forks ?? 0,
        latestTag: gh?.latestTag ?? null,
        defaultBranch: gh?.defaultBranch ?? 'main',
      },
      stats: {
        total: statRow?.totalDownloads ?? 0,
        weekly: weeklyRows.map((w) => ({ week: w.weekStart, count: w.downloads })),
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    readmeMarkdown: gh?.readmeMarkdown ?? null,
  };
}

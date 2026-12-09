import { Hono } from 'hono';
import { desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { z } from 'zod';
import * as schema from '../db/schema';
import { auditLogs, contactMessages, projects } from '../db/schema';
import type { HonoEnv } from '../types';
import { requireAdmin } from '../middleware/auth';
import { getGithubRepoData } from '../services/github.service';
import { getProjectDetail, listProjects } from '../services/project.service';
import { ensureSeededProjects } from '../services/seed.service';

const InstallMethodSchema = z.object({
  label: z.string().trim().min(1).max(40),
  command: z.string().trim().min(1).max(300),
});

const ProjectUpsertSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
  name: z.string().trim().min(2).max(100),
  tagline: z.string().trim().min(3).max(200),
  description: z.string().trim().min(3).max(2000),
  category: z.enum(['package', 'ui-kit', 'saas', 'app']),
  ecosystem: z.string().trim().min(1).max(40),
  language: z.string().trim().min(1).max(60),
  version: z.string().trim().min(1).max(40).default('1.0.0'),
  license: z.string().trim().min(1).max(40).default('MIT'),
  status: z.enum(['stable', 'beta', 'coming-soon']).default('stable'),
  isPrivate: z.boolean().default(false),
  featured: z.boolean().default(false),
  accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default('#3b82f6'),
  installMethods: z.array(InstallMethodSchema).default([]),
  quickStart: z.string().default(''),
  features: z.array(z.string().trim().min(1)).default([]),
  tags: z.array(z.string().trim().min(1)).default([]),
  landingPage: z.string().trim().url().optional().or(z.literal('')),
  githubUrl: z.string().trim().url(),
  docsUrl: z.string().trim().url().optional().or(z.literal('')),
});

const MONITORED_SERVICES = [
  { name: 'ProfilEase', url: 'https://profilease.byfaraaz.com' },
  { name: 'EdAI', url: 'https://edai.byfaraaz.com' },
  { name: 'FaySo Billing', url: 'https://billing.byfaraaz.com/api/health' },
  { name: 'NoStyle CSS', url: 'https://nostylecss.byfaraaz.com' },
  { name: 'Marketplace', url: 'https://marketplace.byfaraaz.com' },
] as const;

export const adminRoutes = new Hono<HonoEnv>();

adminRoutes.use('*', requireAdmin);

async function recordAudit(
  db: ReturnType<typeof drizzle<typeof schema>>,
  actor: string,
  action: string,
  targetSlug: string,
  details = '',
): Promise<void> {
  await db.insert(auditLogs).values({
    actor,
    action,
    targetSlug,
    details,
    createdAt: new Date().toISOString(),
  });
}

adminRoutes.get('/me', (c) => {
  return c.json({ ok: true, admin: c.get('admin') });
});

adminRoutes.get('/projects', async (c) => {
  const db = drizzle(c.env.marketplace_db, { schema });
  await ensureSeededProjects(db);
  const page = Number(c.req.query('page') ?? 1);
  const limit = Number(c.req.query('limit') ?? 10);
  const includeDeleted = c.req.query('includeDeleted') === '1';
  const result = await listProjects(db, {
    page: Number.isFinite(page) ? page : 1,
    limit: Number.isFinite(limit) ? limit : 10,
    q: c.req.query('q'),
    category: c.req.query('category'),
    status: c.req.query('status'),
    includeDeleted,
  });
  return c.json(result);
});

adminRoutes.post('/projects', async (c) => {
  const raw: unknown = await c.req.json().catch(() => null);
  const parsed = ProjectUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      {
        error: 'Validation failed',
        issues: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      },
      400,
    );
  }

  const db = drizzle(c.env.marketplace_db, { schema });
  await ensureSeededProjects(db);
  const d = parsed.data;
  const now = new Date().toISOString();

  const existing = await db.select({ slug: projects.slug }).from(projects).where(eq(projects.slug, d.slug)).get();

  await db
    .insert(projects)
    .values({
      slug: d.slug,
      name: d.name,
      tagline: d.tagline,
      description: d.description,
      category: d.category,
      ecosystem: d.ecosystem,
      language: d.language,
      version: d.version,
      license: d.license,
      status: d.status,
      isPrivate: d.isPrivate ? 1 : 0,
      featured: d.featured ? 1 : 0,
      accentColor: d.accentColor,
      installMethodsJson: JSON.stringify(d.installMethods),
      quickStart: d.quickStart,
      featuresJson: JSON.stringify(d.features),
      tagsJson: JSON.stringify(d.tags),
      landingPage: d.landingPage || null,
      githubUrl: d.githubUrl,
      docsUrl: d.docsUrl || null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: projects.slug,
      set: {
        name: d.name,
        tagline: d.tagline,
        description: d.description,
        category: d.category,
        ecosystem: d.ecosystem,
        language: d.language,
        version: d.version,
        license: d.license,
        status: d.status,
        isPrivate: d.isPrivate ? 1 : 0,
        featured: d.featured ? 1 : 0,
        accentColor: d.accentColor,
        installMethodsJson: JSON.stringify(d.installMethods),
        quickStart: d.quickStart,
        featuresJson: JSON.stringify(d.features),
        tagsJson: JSON.stringify(d.tags),
        landingPage: d.landingPage || null,
        githubUrl: d.githubUrl,
        docsUrl: d.docsUrl || null,
        deletedAt: null,
        updatedAt: now,
      },
    });

  // Prime GitHub metadata + README cache immediately
  await getGithubRepoData(db, d.githubUrl, c.env.GITHUB_TOKEN, true);
  await recordAudit(
    db,
    c.get('admin')?.email ?? 'admin',
    existing ? 'update' : 'create',
    d.slug,
    `${d.name} (${d.category})`,
  );
  const detail = await getProjectDetail(db, d.slug, c.env.GITHUB_TOKEN);
  return c.json({ ok: true, project: detail?.project }, 201);
});

adminRoutes.post('/projects/:slug/sync', async (c) => {
  const slug = c.req.param('slug');
  const db = drizzle(c.env.marketplace_db, { schema });
  const detail = await getProjectDetail(db, slug, c.env.GITHUB_TOKEN, true);
  if (!detail) {
    return c.json({ error: 'Project not found' }, 404);
  }
  await recordAudit(db, c.get('admin')?.email ?? 'admin', 'sync', slug, 'Synced GitHub metadata & README');
  return c.json({ ok: true, project: detail.project });
});

adminRoutes.post('/projects/:slug/restore', async (c) => {
  const slug = c.req.param('slug');
  const db = drizzle(c.env.marketplace_db, { schema });
  const now = new Date().toISOString();
  await db.update(projects).set({ deletedAt: null, updatedAt: now }).where(eq(projects.slug, slug));
  await recordAudit(db, c.get('admin')?.email ?? 'admin', 'restore', slug, 'Restored soft-deleted project');
  return c.json({ ok: true, slug });
});

adminRoutes.delete('/projects/:slug', async (c) => {
  const slug = c.req.param('slug');
  const permanent = c.req.query('permanent') === '1';
  const db = drizzle(c.env.marketplace_db, { schema });
  const actor = c.get('admin')?.email ?? 'admin';
  if (permanent) {
    await db.delete(projects).where(eq(projects.slug, slug));
    await recordAudit(db, actor, 'delete-permanent', slug, 'Permanently deleted project');
  } else {
    const now = new Date().toISOString();
    await db.update(projects).set({ deletedAt: now, updatedAt: now }).where(eq(projects.slug, slug));
    await recordAudit(db, actor, 'soft-delete', slug, 'Moved project to trash');
  }
  return c.json({ ok: true, slug, permanent });
});

adminRoutes.get('/audit-logs', async (c) => {
  const db = drizzle(c.env.marketplace_db, { schema });
  const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(40);
  return c.json({ logs: rows });
});

adminRoutes.get('/messages', async (c) => {
  const db = drizzle(c.env.marketplace_db, { schema });
  const rows = await db
    .select()
    .from(contactMessages)
    .orderBy(desc(contactMessages.id))
    .limit(50);
  return c.json({ messages: rows });
});

adminRoutes.get('/health-check', async (c) => {
  const checks = await Promise.all(
    MONITORED_SERVICES.map(async (svc) => {
      const start = Date.now();
      try {
        const res = await fetch(svc.url, {
          method: 'HEAD',
          signal: AbortSignal.timeout(2500),
        });
        return {
          name: svc.name,
          url: svc.url,
          ok: res.status < 400,
          status: res.status,
          latencyMs: Date.now() - start,
        };
      } catch {
        return {
          name: svc.name,
          url: svc.url,
          ok: false,
          status: 0,
          latencyMs: Date.now() - start,
        };
      }
    }),
  );
  return c.json({ services: checks, checkedAt: new Date().toISOString() });
});

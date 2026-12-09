import { Hono } from 'hono';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { z } from 'zod';
import * as schema from '../db/schema';
import { contactMessages, githubCache, packageStats, projects, weeklyDownloads } from '../db/schema';
import type { HonoEnv } from '../types';
import { getProjectDetail, listProjects } from '../services/project.service';
import { renderProjectPreviewSvg } from '../services/github.service';
import { ensureSeededProjects } from '../services/seed.service';

const ContactSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please provide a valid email address'),
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters').max(140),
  message: z.string().trim().min(10, 'Message must be at least 10 characters').max(2000),
});

function getCurrentWeekStart(): string {
  const now = new Date();
  const day = now.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday));
  return monday.toISOString().slice(0, 10);
}

async function sendViaResend(
  apiKey: string,
  from: string,
  to: string,
  payload: z.infer<typeof ContactSchema>,
): Promise<boolean> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      reply_to: payload.email,
      subject: `[Marketplace Contact] ${payload.subject}`,
      text: `From: ${payload.name} <${payload.email}>\n\n${payload.message}`,
    }),
  });
  return res.ok;
}

export const publicRoutes = new Hono<HonoEnv>();

publicRoutes.get('/health', (c) => c.json({ ok: true, service: 'marketplace-api', orm: 'drizzle-d1' }));

publicRoutes.get('/projects', async (c) => {
  const db = drizzle(c.env.marketplace_db, { schema });
  await ensureSeededProjects(db);
  const page = Number(c.req.query('page') ?? 1);
  const limit = Number(c.req.query('limit') ?? 50);
  const result = await listProjects(db, {
    page: Number.isFinite(page) ? page : 1,
    limit: Number.isFinite(limit) ? limit : 50,
    q: c.req.query('q'),
    category: c.req.query('category'),
    status: c.req.query('status'),
  });
  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return c.json(result);
});

publicRoutes.get('/projects/:slug/preview.svg', async (c) => {
  const slug = c.req.param('slug');
  const db = drizzle(c.env.marketplace_db, { schema });
  await ensureSeededProjects(db);
  const row = await db.select().from(projects).where(eq(projects.slug, slug)).get();
  const gh = row
    ? await db
        .select()
        .from(githubCache)
        .where(eq(githubCache.repo, row.githubUrl.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '')))
        .get()
    : undefined;

  const svg = renderProjectPreviewSvg({
    name: row?.name ?? slug,
    tagline: row?.tagline ?? 'Open-source project by Faraaz Khan',
    category: row?.category ?? 'project',
    language: row?.language ?? 'TypeScript',
    version: gh?.latestTag?.replace(/^v/i, '') || row?.version || '1.0.0',
    accentColor: row?.accentColor ?? '#3b82f6',
    stars: gh?.stars ?? 0,
    landingPage: row?.landingPage ?? null,
  });

  return c.body(svg, 200, {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
  });
});

publicRoutes.get('/projects/:slug', async (c) => {
  const slug = c.req.param('slug');
  const forceRefresh = c.req.query('refresh') === '1';
  const db = drizzle(c.env.marketplace_db, { schema });
  await ensureSeededProjects(db);
  const detail = await getProjectDetail(db, slug, c.env.GITHUB_TOKEN, forceRefresh);
  if (!detail) {
    return c.json({ error: 'Project not found' }, 404);
  }
  if (!forceRefresh) {
    c.header('Cache-Control', 'public, max-age=120, stale-while-revalidate=3600');
  }
  return c.json(detail);
});

publicRoutes.get('/stats', async (c) => {
  const db = drizzle(c.env.marketplace_db, { schema });
  const [statsRows, weeklyRows] = await Promise.all([
    db.select().from(packageStats),
    db.select().from(weeklyDownloads).orderBy(asc(weeklyDownloads.weekStart)),
  ]);

  const stats: Record<string, { total: number; weekly: Array<{ week: string; count: number }> }> = {};
  for (const row of statsRows) {
    stats[row.slug] = { total: row.totalDownloads, weekly: [] };
  }
  for (const row of weeklyRows) {
    const existing = stats[row.slug] ?? { total: 0, weekly: [] };
    existing.weekly.push({ week: row.weekStart, count: row.downloads });
    stats[row.slug] = existing;
  }
  return c.json({ stats });
});

publicRoutes.get('/stats/:slug', async (c) => {
  const slug = c.req.param('slug');
  const db = drizzle(c.env.marketplace_db, { schema });
  const [statRow, weeklyRows] = await Promise.all([
    db.select().from(packageStats).where(eq(packageStats.slug, slug)).get(),
    db
      .select()
      .from(weeklyDownloads)
      .where(eq(weeklyDownloads.slug, slug))
      .orderBy(asc(weeklyDownloads.weekStart)),
  ]);

  return c.json({
    slug,
    stats: {
      total: statRow?.totalDownloads ?? 0,
      weekly: weeklyRows.map((r) => ({ week: r.weekStart, count: r.downloads })),
    },
  });
});

publicRoutes.post('/stats/:slug/download', async (c) => {
  const slug = c.req.param('slug');
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return c.json({ error: 'Invalid project slug' }, 400);
  }
  const db = drizzle(c.env.marketplace_db, { schema });
  const existingProj = await db
    .select({ slug: projects.slug })
    .from(projects)
    .where(and(eq(projects.slug, slug), isNull(projects.deletedAt)))
    .get();
  if (!existingProj) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const nowIso = new Date().toISOString();
  const weekStart = getCurrentWeekStart();

  await db
    .insert(packageStats)
    .values({ slug, totalDownloads: 1, updatedAt: nowIso })
    .onConflictDoUpdate({
      target: packageStats.slug,
      set: {
        totalDownloads: sql`${packageStats.totalDownloads} + 1`,
        updatedAt: nowIso,
      },
    });

  await db
    .insert(weeklyDownloads)
    .values({ slug, weekStart, downloads: 1 })
    .onConflictDoUpdate({
      target: [weeklyDownloads.slug, weeklyDownloads.weekStart],
      set: {
        downloads: sql`${weeklyDownloads.downloads} + 1`,
      },
    });

  const [statRow, weeklyRows] = await Promise.all([
    db.select().from(packageStats).where(eq(packageStats.slug, slug)).get(),
    db
      .select()
      .from(weeklyDownloads)
      .where(eq(weeklyDownloads.slug, slug))
      .orderBy(asc(weeklyDownloads.weekStart)),
  ]);

  return c.json({
    slug,
    stats: {
      total: statRow?.totalDownloads ?? 1,
      weekly: weeklyRows.map((r) => ({ week: r.weekStart, count: r.downloads })),
    },
  });
});

publicRoutes.post('/contact', async (c) => {
  const rawBody: unknown = await c.req.json().catch(() => null);
  const parsed = ContactSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: 'Validation failed',
        issues: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400,
    );
  }

  const db = drizzle(c.env.marketplace_db, { schema });
  const data = parsed.data;
  await db.insert(contactMessages).values({
    name: data.name,
    email: data.email,
    subject: data.subject,
    message: data.message,
    createdAt: new Date().toISOString(),
  });

  let emailDispatched = false;
  if (c.env.RESEND_API_KEY) {
    emailDispatched = await sendViaResend(
      c.env.RESEND_API_KEY,
      c.env.CONTACT_FROM_EMAIL,
      c.env.CONTACT_TO_EMAIL,
      data,
    );
  }

  return c.json({
    ok: true,
    emailDispatched,
    message: 'Thank you! Your message has been received.',
  });
});

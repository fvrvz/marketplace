import { Hono } from 'hono';
import { asc, desc, gt, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { z } from 'zod';
import * as schema from '../db/schema';
import {
  activeSessions,
  dailyAnalytics,
  packageStats,
  visitorDailyDedup,
  weeklyDownloads,
} from '../db/schema';
import type { HonoEnv } from '../types';
import { requireAdmin } from '../middleware/auth';

const HitSchema = z.object({
  sessionId: z.string().trim().min(4).max(120),
  path: z.string().trim().min(1).max(300),
  referrer: z.string().trim().max(300).optional().default(''),
});

const ACTIVE_WINDOW_MS = 180_000; // 3 minutes for realtime active visitors

async function hashVisitor(ip: string, ua: string, date: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${date}:${ip}:${ua}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest).slice(0, 12))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function weekStartFromDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d.toISOString().slice(0, 10);
}

export const analyticsRoutes = new Hono<HonoEnv>();

analyticsRoutes.post('/hit', async (c) => {
  const raw: unknown = await c.req.json().catch(() => null);
  const parsed = HitSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid analytics payload' }, 400);
  }

  const db = drizzle(c.env.marketplace_db, { schema });
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const date = todayUtc();
  const ip = c.req.header('CF-Connecting-IP') || '0.0.0.0';
  const ua = c.req.header('User-Agent') || 'unknown';
  const visitorHash = await hashVisitor(ip, ua, date);

  // Check if visitor already counted today
  const insertedDedup = await db
    .insert(visitorDailyDedup)
    .values({ date, visitorHash })
    .onConflictDoNothing()
    .returning();
  const isNewVisitor = insertedDedup.length > 0 ? 1 : 0;

  await db
    .insert(dailyAnalytics)
    .values({
      date,
      pageViews: 1,
      uniqueVisitors: isNewVisitor,
      updatedAt: nowIso,
    })
    .onConflictDoUpdate({
      target: dailyAnalytics.date,
      set: {
        pageViews: sql`${dailyAnalytics.pageViews} + 1`,
        uniqueVisitors: sql`${dailyAnalytics.uniqueVisitors} + ${isNewVisitor}`,
        updatedAt: nowIso,
      },
    });

  await db
    .insert(activeSessions)
    .values({
      sessionId: parsed.data.sessionId,
      path: parsed.data.path,
      referrer: parsed.data.referrer,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: activeSessions.sessionId,
      set: {
        path: parsed.data.path,
        referrer: parsed.data.referrer,
        lastSeenAt: now,
      },
    });

  return c.json({ ok: true });
});

analyticsRoutes.post('/heartbeat', async (c) => {
  const raw: unknown = await c.req.json().catch(() => null);
  const parsed = HitSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid heartbeat payload' }, 400);
  }

  const db = drizzle(c.env.marketplace_db, { schema });
  const now = Date.now();
  await db
    .insert(activeSessions)
    .values({
      sessionId: parsed.data.sessionId,
      path: parsed.data.path,
      referrer: parsed.data.referrer,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: activeSessions.sessionId,
      set: {
        path: parsed.data.path,
        lastSeenAt: now,
      },
    });

  return c.json({ ok: true });
});

analyticsRoutes.get('/summary', requireAdmin, async (c) => {
  const db = drizzle(c.env.marketplace_db, { schema });
  const now = Date.now();
  const cutoff = now - ACTIVE_WINDOW_MS;

  // Prune stale sessions older than 1 hour
  await db.delete(activeSessions).where(lt(activeSessions.lastSeenAt, now - 3_600_000));

  const [activeRows, dailyRows, weeklyRows, topPackageRows] = await Promise.all([
    db
      .select()
      .from(activeSessions)
      .where(gt(activeSessions.lastSeenAt, cutoff))
      .orderBy(desc(activeSessions.lastSeenAt)),
    db
      .select()
      .from(dailyAnalytics)
      .orderBy(desc(dailyAnalytics.date))
      .limit(30),
    db
      .select({
        week: weeklyDownloads.weekStart,
        downloads: sql<number>`sum(${weeklyDownloads.downloads})`,
      })
      .from(weeklyDownloads)
      .groupBy(weeklyDownloads.weekStart)
      .orderBy(asc(weeklyDownloads.weekStart)),
    db
      .select()
      .from(packageStats)
      .orderBy(desc(packageStats.totalDownloads))
      .limit(10),
  ]);

  const dailyChrono = [...dailyRows].reverse();
  const weeklyVisitorMap = new Map<string, { visitors: number; pageViews: number }>();
  for (const row of dailyChrono) {
    const wk = weekStartFromDate(row.date);
    const cur = weeklyVisitorMap.get(wk) ?? { visitors: 0, pageViews: 0 };
    cur.visitors += row.uniqueVisitors;
    cur.pageViews += row.pageViews;
    weeklyVisitorMap.set(wk, cur);
  }

  const weekKeys = Array.from(
    new Set([...weeklyVisitorMap.keys(), ...weeklyRows.map((w) => w.week)]),
  ).sort();
  const downloadMap = new Map(weeklyRows.map((w) => [w.week, Number(w.downloads ?? 0)]));

  const weekly = weekKeys.slice(-12).map((week) => ({
    week,
    visitors: weeklyVisitorMap.get(week)?.visitors ?? 0,
    pageViews: weeklyVisitorMap.get(week)?.pageViews ?? 0,
    downloads: downloadMap.get(week) ?? 0,
  }));

  const today = todayUtc();
  const todayRow = dailyRows.find((d) => d.date === today);

  return c.json({
    realtime: {
      activeVisitors: activeRows.length,
      sessions: activeRows.map((s) => ({
        path: s.path,
        referrer: s.referrer,
        secondsAgo: Math.max(0, Math.round((now - s.lastSeenAt) / 1000)),
      })),
    },
    today: {
      pageViews: todayRow?.pageViews ?? 0,
      uniqueVisitors: todayRow?.uniqueVisitors ?? 0,
    },
    daily: dailyChrono.map((d) => ({
      date: d.date,
      pageViews: d.pageViews,
      uniqueVisitors: d.uniqueVisitors,
    })),
    weekly,
    topPackages: topPackageRows.map((p) => ({
      slug: p.slug,
      downloads: p.totalDownloads,
    })),
  });
});

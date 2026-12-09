import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import { projects } from '../db/schema';
import type { HonoEnv } from '../types';
import { getGithubRepoData, parseGithubRepo } from '../services/github.service';

async function verifyGithubSignature(secret: string, bodyText: string, signatureHeader: string): Promise<boolean> {
  if (!signatureHeader.startsWith('sha256=')) return false;
  const expectedHex = signatureHeader.slice(7).trim().toLowerCase();
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(bodyText));
  const actualHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (actualHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < actualHex.length; i += 1) {
    diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

export const webhookRoutes = new Hono<HonoEnv>();

webhookRoutes.post('/github', async (c) => {
  const secret = c.env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return c.json({ error: 'GITHUB_WEBHOOK_SECRET not configured' }, 501);
  }

  const bodyText = await c.req.text();
  const sig = c.req.header('X-Hub-Signature-256') ?? '';
  const valid = await verifyGithubSignature(secret, bodyText, sig);
  if (!valid) {
    return c.json({ error: 'Invalid signature' }, 401);
  }

  const event = c.req.header('X-GitHub-Event') ?? '';
  if (event !== 'push' && event !== 'release' && event !== 'repository') {
    return c.json({ ok: true, ignored: event });
  }

  let payload: { repository?: { full_name?: string } } = {};
  try {
    payload = JSON.parse(bodyText) as { repository?: { full_name?: string } };
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }

  const repoFullName = payload.repository?.full_name?.toLowerCase();
  if (!repoFullName) {
    return c.json({ ok: true, synced: 0 });
  }

  const db = drizzle(c.env.marketplace_db, { schema });
  const allProjects = await db.select().from(projects);
  const matching = allProjects.filter(
    (p) => parseGithubRepo(p.githubUrl)?.toLowerCase() === repoFullName,
  );

  for (const proj of matching) {
    await getGithubRepoData(db, proj.githubUrl, c.env.GITHUB_TOKEN, true);
  }

  return c.json({ ok: true, event, repo: repoFullName, synced: matching.length });
});

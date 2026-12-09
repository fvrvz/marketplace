import type { Next } from 'hono';
import type { AppContext, Env } from '../types';

interface JwkKey {
  kid: string;
  kty: string;
  n?: string;
  e?: string;
  alg?: string;
}

const jwksCache = new Map<string, { keys: JwkKey[]; fetchedAt: number }>();

function decodeBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

async function fetchJwks(teamDomain: string): Promise<JwkKey[]> {
  const cached = jwksCache.get(teamDomain);
  if (cached && Date.now() - cached.fetchedAt < 300_000) {
    return cached.keys;
  }
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) return [];
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(teamDomain, { keys, fetchedAt: Date.now() });
  return keys;
}

async function verifyCfAccessJwt(token: string, env: Env): Promise<string | null> {
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim();
  const aud = env.CF_ACCESS_AUD?.trim();
  if (!teamDomain || !aud) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(headerB64))) as {
      kid?: string;
      alg?: string;
    };
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(payloadB64))) as {
      aud?: string | string[];
      exp?: number;
      email?: string;
    };

    const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audList.includes(aud)) return null;
    if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) return null;

    const keys = await fetchJwks(teamDomain);
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk || !jwk.n || !jwk.e) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );

    const dataBytes = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const sigBytes = decodeBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      sigBytes.buffer as ArrayBuffer,
      dataBytes,
    );
    if (!valid) return null;

    return payload.email || 'cf-access-admin';
  } catch {
    return null;
  }
}

export async function requireAdmin(c: AppContext, next: Next): Promise<Response | void> {
  const cfToken =
    c.req.header('Cf-Access-Jwt-Assertion') ||
    c.req.header('X-Cf-Access-Jwt');

  if (cfToken) {
    const email = await verifyCfAccessJwt(cfToken, c.env);
    if (email) {
      c.set('admin', { method: 'cf-access', email });
      await next();
      return;
    }
  }

  const authHeader = c.req.header('Authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const configuredKey = c.env.ADMIN_API_KEY?.trim();

  if (configuredKey && bearer && bearer === configuredKey) {
    c.set('admin', { method: 'bearer', email: 'cli-admin@byfaraaz.com' });
    await next();
    return;
  }

  return c.json(
    {
      error: 'Unauthorized',
      hint: 'Authenticate via Cloudflare Zero Trust Access or provide a valid ADMIN_API_KEY Bearer token.',
    },
    401,
  );
}

import { getApiBaseUrl } from './statsClient';

const SESSION_KEY = 'mp_visitor_session_id';
let lastHitPath = '';
let lastHitAt = 0;

function getOrCreateSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return `s-${Date.now()}`;
  }
}

export function initMarketplaceAnalytics(): void {
  if (typeof window === 'undefined') return;
  const path = window.location.pathname || '/';
  if (path.startsWith('/admin')) return;

  // Deduplicate rapid duplicate astro:page-load events on the same path
  const now = Date.now();
  if (path === lastHitPath && now - lastHitAt < 5000) return;
  lastHitPath = path;
  lastHitAt = now;

  const sessionId = getOrCreateSessionId();
  try {
    void fetch(`${getApiBaseUrl()}/api/analytics/hit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        path,
        referrer: document.referrer || '',
      }),
      keepalive: true,
    });
  } catch {
    // ignore analytics errors
  }
}

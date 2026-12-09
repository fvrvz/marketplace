import { getApiBaseUrl } from './statsClient';

const SESSION_KEY = 'mp_visitor_session_id';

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

function sendBeaconOrFetch(endpoint: string, payload: Record<string, string>): void {
  const url = `${getApiBaseUrl()}${endpoint}`;
  const body = JSON.stringify(payload);
  try {
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    });
  } catch {
    // ignore analytics errors
  }
}

export function initMarketplaceAnalytics(): void {
  if (typeof window === 'undefined') return;
  const path = window.location.pathname || '/';
  if (path.startsWith('/admin')) return;

  const sessionId = getOrCreateSessionId();
  sendBeaconOrFetch('/api/analytics/hit', {
    sessionId,
    path,
    referrer: document.referrer || '',
  });

  const globalObj = window as unknown as { __mpHeartbeatTimer?: number };
  if (globalObj.__mpHeartbeatTimer) {
    window.clearInterval(globalObj.__mpHeartbeatTimer);
  }
  globalObj.__mpHeartbeatTimer = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const currentPath = window.location.pathname || '/';
    if (currentPath.startsWith('/admin')) return;
    sendBeaconOrFetch('/api/analytics/heartbeat', {
      sessionId,
      path: currentPath,
      referrer: '',
    });
  }, 30_000);
}

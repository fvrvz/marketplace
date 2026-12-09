import Chart from 'chart.js/auto';
import {
  checkAdminSession,
  deleteAdminProject,
  fetchAdminMessages,
  fetchAdminProjects,
  fetchAnalyticsSummary,
  fetchServiceHealth,
  syncAdminProject,
  upsertAdminProject,
  type AnalyticsSummaryResponse,
  type LiveProjectDto,
} from './marketplaceApi';

const TOKEN_STORAGE_KEY = 'mp_admin_bearer_token';

let dailyChart: Chart | null = null;
let weeklyChart: Chart | null = null;
let topChart: Chart | null = null;
let pollTimer: number | null = null;

function getSavedToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function saveToken(token: string): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function chartColors(): { text: string; grid: string } {
  const isDark = (document.documentElement.getAttribute('data-theme') ?? 'dark') === 'dark';
  return {
    text: isDark ? '#a1a1aa' : '#52525b',
    grid: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
  };
}

function renderCharts(summary: AnalyticsSummaryResponse): void {
  const { text, grid } = chartColors();

  const dailyCanvas = document.getElementById('chart-daily-visitors') as HTMLCanvasElement | null;
  if (dailyCanvas) {
    dailyChart?.destroy();
    dailyChart = new Chart(dailyCanvas, {
      type: 'line',
      data: {
        labels: summary.daily.map((d) => d.date.slice(5)),
        datasets: [
          {
            label: 'Unique Visitors',
            data: summary.daily.map((d) => d.uniqueVisitors),
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.18)',
            fill: true,
            tension: 0.35,
          },
          {
            label: 'Page Views',
            data: summary.daily.map((d) => d.pageViews),
            borderColor: '#06b6d4',
            backgroundColor: 'rgba(6, 182, 212, 0.08)',
            fill: true,
            tension: 0.35,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: text } } },
        scales: {
          x: { ticks: { color: text }, grid: { color: grid } },
          y: { beginAtZero: true, ticks: { color: text, precision: 0 }, grid: { color: grid } },
        },
      },
    });
  }

  const weeklyCanvas = document.getElementById('chart-weekly-trends') as HTMLCanvasElement | null;
  if (weeklyCanvas) {
    weeklyChart?.destroy();
    weeklyChart = new Chart(weeklyCanvas, {
      type: 'bar',
      data: {
        labels: summary.weekly.map((w) => w.week.slice(5)),
        datasets: [
          {
            label: 'Weekly Visitors',
            data: summary.weekly.map((w) => w.visitors),
            backgroundColor: 'rgba(59, 130, 246, 0.75)',
            borderRadius: 6,
          },
          {
            label: 'Weekly Downloads',
            data: summary.weekly.map((w) => w.downloads),
            backgroundColor: 'rgba(16, 185, 129, 0.75)',
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: text } } },
        scales: {
          x: { ticks: { color: text }, grid: { color: grid } },
          y: { beginAtZero: true, ticks: { color: text, precision: 0 }, grid: { color: grid } },
        },
      },
    });
  }

  const topCanvas = document.getElementById('chart-top-packages') as HTMLCanvasElement | null;
  if (topCanvas) {
    topChart?.destroy();
    topChart = new Chart(topCanvas, {
      type: 'bar',
      data: {
        labels: summary.topPackages.map((p) => p.slug),
        datasets: [
          {
            label: 'Total Downloads',
            data: summary.topPackages.map((p) => p.downloads),
            backgroundColor: '#8b5cf6',
            borderRadius: 6,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { color: text, precision: 0 }, grid: { color: grid } },
          y: { ticks: { color: text }, grid: { display: false } },
        },
      },
    });
  }
}

function renderRealtimeAndKpis(
  summary: AnalyticsSummaryResponse,
  projectsList: readonly LiveProjectDto[],
): void {
  const activeEl = document.getElementById('kpi-active-visitors');
  const todayVisitorsEl = document.getElementById('kpi-today-visitors');
  const todayViewsEl = document.getElementById('kpi-today-views');
  const totalProjectsEl = document.getElementById('kpi-total-projects');
  const totalDownloadsEl = document.getElementById('kpi-total-downloads');
  const sessionsEl = document.getElementById('realtime-sessions-list');

  if (activeEl) activeEl.textContent = String(summary.realtime.activeVisitors);
  if (todayVisitorsEl) todayVisitorsEl.textContent = summary.today.uniqueVisitors.toLocaleString();
  if (todayViewsEl) todayViewsEl.textContent = summary.today.pageViews.toLocaleString();
  if (totalProjectsEl) totalProjectsEl.textContent = String(projectsList.length);
  if (totalDownloadsEl) {
    const sum = projectsList.reduce((acc, p) => acc + p.stats.total, 0);
    totalDownloadsEl.textContent = sum.toLocaleString();
  }

  if (sessionsEl) {
    if (summary.realtime.sessions.length === 0) {
      sessionsEl.innerHTML =
        '<p style="color: var(--mp-subtle); font-size: 0.85rem; margin: 0;">No active visitors in the last 3 minutes.</p>';
    } else {
      sessionsEl.innerHTML = summary.realtime.sessions
        .map(
          (s) => `
          <div class="flex items-center justify-between gap-2" style="padding: 0.5rem 0.65rem; border-radius: 8px; background: var(--mp-surface-2); font-size: 0.82rem;">
            <span class="mp-mono">${escapeHtml(s.path)}</span>
            <span style="color: var(--mp-subtle);">${s.secondsAgo}s ago</span>
          </div>`,
        )
        .join('');
    }
  }
}

function renderProjectsTable(
  projectsList: readonly LiveProjectDto[],
  onEdit: (p: LiveProjectDto) => void,
  onRefreshAll: () => Promise<void>,
  token: string,
): void {
  const tbody = document.getElementById('admin-projects-tbody');
  if (!tbody) return;

  tbody.innerHTML = projectsList
    .map(
      (p) => `
      <tr style="border-bottom: 1px solid var(--mp-border);">
        <td style="padding: 0.7rem 0.6rem;">
          <div style="font-weight: 700;">${escapeHtml(p.name)}</div>
          <div class="mp-mono" style="font-size: 0.75rem; color: var(--mp-subtle);">/${escapeHtml(p.slug)} · v${escapeHtml(p.version)}</div>
        </td>
        <td style="padding: 0.7rem 0.6rem; font-size: 0.8rem;">
          <span class="mp-badge">${escapeHtml(p.category)}</span>
          <span style="color: var(--mp-subtle); margin-left: 0.35rem;">${escapeHtml(p.language)}</span>
        </td>
        <td style="padding: 0.7rem 0.6rem; font-size: 0.8rem;">
          <span class="mp-badge">${p.descriptionSource === 'github' ? 'GitHub' : 'Custom'}</span>
          ${p.github.stars > 0 ? `<span style="margin-left: 0.35rem; color: var(--mp-subtle);">★ ${p.github.stars}</span>` : ''}
        </td>
        <td style="padding: 0.7rem 0.6rem; font-size: 0.82rem;" class="mp-mono">
          ${p.stats.total.toLocaleString()}
        </td>
        <td style="padding: 0.7rem 0.6rem; text-align: right;">
          <div class="flex items-center justify-end gap-2">
            <button type="button" class="mp-btn" data-sync-slug="${escapeHtml(p.slug)}" style="height: 30px; padding: 0 0.65rem; font-size: 0.75rem;">Sync GH</button>
            <button type="button" class="mp-btn" data-edit-slug="${escapeHtml(p.slug)}" style="height: 30px; padding: 0 0.65rem; font-size: 0.75rem;">Edit</button>
            <button type="button" class="mp-btn" data-del-slug="${escapeHtml(p.slug)}" style="height: 30px; padding: 0 0.65rem; font-size: 0.75rem; color: #ef4444;">Delete</button>
          </div>
        </td>
      </tr>`,
    )
    .join('');

  tbody.querySelectorAll<HTMLButtonElement>('[data-edit-slug]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slug = btn.dataset.editSlug;
      const found = projectsList.find((item) => item.slug === slug);
      if (found) onEdit(found);
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-sync-slug]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.syncSlug;
      if (!slug) return;
      btn.disabled = true;
      btn.textContent = 'Syncing...';
      await syncAdminProject(slug, token);
      await onRefreshAll();
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-del-slug]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.delSlug;
      if (!slug || !window.confirm(`Delete project "${slug}" from D1?`)) return;
      await deleteAdminProject(slug, token);
      await onRefreshAll();
    });
  });
}

function populateProjectForm(p?: LiveProjectDto): void {
  const setVal = (id: string, val: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
    if (el) el.value = val;
  };
  const setCheck = (id: string, val: boolean) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.checked = val;
  };

  setVal('proj-slug', p?.slug ?? '');
  setVal('proj-name', p?.name ?? '');
  setVal('proj-tagline', p?.tagline ?? '');
  setVal('proj-description', p?.customDescription ?? '');
  setVal('proj-category', p?.category ?? 'package');
  setVal('proj-ecosystem', p?.ecosystem ?? 'npm');
  setVal('proj-language', p?.language ?? 'TypeScript');
  setVal('proj-version', p?.version ?? '1.0.0');
  setVal('proj-github', p?.links.github ?? '');
  setVal('proj-landing', p?.links.landingPage ?? '');
  setVal('proj-tags', p?.tags.join(', ') ?? '');
  setVal('proj-install', p?.installMethods[0]?.command ?? '');
  setVal('proj-install-label', p?.installMethods[0]?.label ?? 'npm');
  setCheck('proj-featured', Boolean(p?.featured));
  setCheck('proj-private', Boolean(p?.isPrivate));
}

export async function initAdminDashboard(): Promise<void> {
  const gateEl = document.getElementById('admin-auth-gate');
  const appEl = document.getElementById('admin-app-shell');
  const identityEl = document.getElementById('admin-identity-badge');
  const tokenForm = document.getElementById('admin-token-form') as HTMLFormElement | null;
  const tokenInput = document.getElementById('admin-token-input') as HTMLInputElement | null;
  const authErrorEl = document.getElementById('admin-auth-error');

  let activeToken = getSavedToken();
  const session = await checkAdminSession(activeToken);

  if (!session.ok) {
    if (gateEl) gateEl.style.display = 'block';
    if (appEl) appEl.style.display = 'none';

    tokenForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const candidate = tokenInput?.value.trim() ?? '';
      const check = await checkAdminSession(candidate);
      if (check.ok) {
        saveToken(candidate);
        window.location.reload();
      } else if (authErrorEl) {
        authErrorEl.textContent = 'Invalid ADMIN_API_KEY or Cloudflare Access session.';
        authErrorEl.style.display = 'block';
      }
    });
    return;
  }

  if (gateEl) gateEl.style.display = 'none';
  if (appEl) appEl.style.display = 'block';
  if (identityEl) {
    identityEl.textContent = `${session.email ?? 'admin'} (${session.method ?? 'auth'})`;
  }

  const refreshAll = async (): Promise<void> => {
    const [summary, projectsList, messages, health] = await Promise.all([
      fetchAnalyticsSummary(activeToken),
      fetchAdminProjects(activeToken),
      fetchAdminMessages(activeToken),
      fetchServiceHealth(activeToken),
    ]);

    const list = projectsList ?? [];
    if (summary) {
      renderRealtimeAndKpis(summary, list);
      renderCharts(summary);
    }

    renderProjectsTable(
      list,
      (proj) => {
        populateProjectForm(proj);
        document.getElementById('project-editor-card')?.scrollIntoView({ behavior: 'smooth' });
      },
      refreshAll,
      activeToken,
    );

    const healthEl = document.getElementById('admin-health-list');
    if (healthEl) {
      healthEl.innerHTML = health
        .map(
          (h) => `
          <div class="flex items-center justify-between gap-2" style="padding: 0.55rem 0.7rem; border-radius: 8px; background: var(--mp-surface-2); font-size: 0.82rem;">
            <span style="font-weight: 600;">${escapeHtml(h.name)}</span>
            <span class="mp-mono" style="color: ${h.ok ? '#10b981' : '#ef4444'};">
              ${h.ok ? `UP (${h.status}) · ${h.latencyMs}ms` : `DOWN (${h.status})`}
            </span>
          </div>`,
        )
        .join('');
    }

    const msgEl = document.getElementById('admin-messages-list');
    if (msgEl) {
      msgEl.innerHTML =
        messages.length === 0
          ? '<p style="color: var(--mp-subtle); font-size: 0.85rem;">No contact messages yet.</p>'
          : messages
              .map(
                (m) => `
              <div style="padding: 0.75rem; border-radius: 10px; border: 1px solid var(--mp-border); background: var(--mp-surface-2);">
                <div class="flex items-center justify-between gap-2" style="margin-bottom: 0.35rem;">
                  <strong>${escapeHtml(m.subject)}</strong>
                  <span class="mp-mono" style="font-size: 0.74rem; color: var(--mp-subtle);">${escapeHtml(m.createdAt.slice(0, 10))}</span>
                </div>
                <div style="font-size: 0.78rem; color: var(--mp-subtle); margin-bottom: 0.4rem;">${escapeHtml(m.name)} &lt;${escapeHtml(m.email)}&gt;</div>
                <p style="margin: 0; font-size: 0.84rem; color: var(--mp-muted);">${escapeHtml(m.message)}</p>
              </div>`,
              )
              .join('');
    }
  };

  await refreshAll();

  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(async () => {
    const [summary, projectsList] = await Promise.all([
      fetchAnalyticsSummary(activeToken),
      fetchAdminProjects(activeToken),
    ]);
    if (summary && projectsList) {
      renderRealtimeAndKpis(summary, projectsList);
    }
  }, 10_000);

  const projectForm = document.getElementById('admin-project-form') as HTMLFormElement | null;
  const formStatus = document.getElementById('admin-project-status');
  projectForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const getVal = (id: string) =>
      (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null)?.value.trim() ?? '';
    const getCheck = (id: string) =>
      Boolean((document.getElementById(id) as HTMLInputElement | null)?.checked);

    const installCmd = getVal('proj-install');
    const installLbl = getVal('proj-install-label') || 'npm';

    const payload = {
      slug: getVal('proj-slug'),
      name: getVal('proj-name'),
      tagline: getVal('proj-tagline'),
      description: getVal('proj-description'),
      category: getVal('proj-category'),
      ecosystem: getVal('proj-ecosystem'),
      language: getVal('proj-language'),
      version: getVal('proj-version') || '1.0.0',
      githubUrl: getVal('proj-github'),
      landingPage: getVal('proj-landing'),
      tags: getVal('proj-tags')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      installMethods: installCmd ? [{ label: installLbl, command: installCmd }] : [],
      featured: getCheck('proj-featured'),
      isPrivate: getCheck('proj-private'),
    };

    if (formStatus) formStatus.textContent = 'Saving & syncing GitHub metadata...';
    const res = await upsertAdminProject(payload, activeToken);
    if (res.ok) {
      if (formStatus) formStatus.textContent = `Saved "${payload.name}" to D1.`;
      populateProjectForm();
      await refreshAll();
    } else if (formStatus) {
      formStatus.textContent = res.error ?? 'Failed to save project.';
    }
  });

  document.getElementById('admin-refresh-btn')?.addEventListener('click', () => void refreshAll());
  document.getElementById('admin-reset-form-btn')?.addEventListener('click', () => populateProjectForm());
}

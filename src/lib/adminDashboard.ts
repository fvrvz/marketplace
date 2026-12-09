import Chart from 'chart.js/auto';
import {
  checkAdminSession,
  deleteAdminProject,
  fetchAdminMessages,
  fetchAdminProjects,
  fetchAnalyticsSummary,
  fetchAuditLogs,
  fetchServiceHealth,
  restoreAdminProject,
  syncAdminProject,
  upsertAdminProject,
  type AnalyticsSummaryResponse,
  type InstallMethodDto,
  type LiveProjectDto,
  type PaginationMeta,
} from './marketplaceApi';

const TOKEN_STORAGE_KEY = 'mp_admin_bearer_token';

let dailyChart: Chart | null = null;
let weeklyChart: Chart | null = null;
let topChart: Chart | null = null;
let pollTimer: number | null = null;

interface TableState {
  page: number;
  limit: number;
  q: string;
  category: string;
  includeDeleted: boolean;
}

const tableState: TableState = {
  page: 1,
  limit: 8,
  q: '',
  category: 'all',
  includeDeleted: false,
};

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
  totalProjectsCount: number,
  totalDownloadsCount: number,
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
  if (totalProjectsEl) totalProjectsEl.textContent = String(totalProjectsCount);
  if (totalDownloadsEl) totalDownloadsEl.textContent = totalDownloadsCount.toLocaleString();

  if (sessionsEl) {
    if (summary.realtime.sessions.length === 0) {
      sessionsEl.innerHTML =
        '<p style="color: var(--mp-subtle); font-size: 0.85rem; margin: 0;">No active visitors in the last 5 minutes.</p>';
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

const ICON_SYNC = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`;
const ICON_EDIT = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const ICON_DELETE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`;
const ICON_RESTORE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`;

function renderProjectsTable(
  projectsList: readonly LiveProjectDto[],
  pagination: PaginationMeta,
  onEdit: (p: LiveProjectDto) => void,
  onReloadProjects: () => Promise<void>,
  token: string,
): void {
  const tbody = document.getElementById('admin-projects-tbody');
  const pageInfo = document.getElementById('admin-page-info');
  const prevBtn = document.getElementById('admin-prev-page') as HTMLButtonElement | null;
  const nextBtn = document.getElementById('admin-next-page') as HTMLButtonElement | null;

  if (pageInfo) {
    pageInfo.textContent = `Page ${pagination.page} of ${pagination.totalPages} · ${pagination.total} projects`;
  }
  if (prevBtn) prevBtn.disabled = pagination.page <= 1;
  if (nextBtn) nextBtn.disabled = pagination.page >= pagination.totalPages;

  if (!tbody) return;

  if (projectsList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="padding: 1.5rem; text-align: center; color: var(--mp-subtle);">No matching projects found.</td></tr>`;
    return;
  }

  tbody.innerHTML = projectsList
    .map(
      (p) => `
      <tr style="border-bottom: 1px solid var(--mp-border); ${p.deletedAt ? 'opacity: 0.65;' : ''}">
        <td style="padding: 0.75rem 0.6rem;">
          <div style="font-weight: 700;">${escapeHtml(p.name)} ${p.deletedAt ? '<span class="mp-badge" style="color:#ef4444;margin-left:0.35rem;">Deleted</span>' : ''}</div>
          <div class="mp-mono" style="font-size: 0.75rem; color: var(--mp-subtle);">/${escapeHtml(p.slug)} · v${escapeHtml(p.version)}</div>
        </td>
        <td style="padding: 0.75rem 0.6rem; font-size: 0.8rem;">
          <span class="mp-badge">${escapeHtml(p.category)}</span>
          <span style="color: var(--mp-subtle); margin-left: 0.35rem;">${escapeHtml(p.language)}</span>
        </td>
        <td style="padding: 0.75rem 0.6rem; font-size: 0.8rem;">
          <span class="mp-badge">${p.descriptionSource === 'github' ? 'GitHub' : 'Custom'}</span>
          ${p.github.stars > 0 ? `<span style="margin-left: 0.35rem; color: var(--mp-subtle);">★ ${p.github.stars}</span>` : ''}
        </td>
        <td style="padding: 0.75rem 0.6rem; font-size: 0.82rem;" class="mp-mono">
          ${p.stats.total.toLocaleString()}
        </td>
        <td style="padding: 0.75rem 0.6rem; text-align: right;">
          <div class="flex items-center justify-end gap-2">
            ${
              p.deletedAt
                ? `<button type="button" class="mp-icon-btn" data-restore-slug="${escapeHtml(p.slug)}" data-tooltip="Restore project" aria-label="Restore project">${ICON_RESTORE}</button>
                   <button type="button" class="mp-icon-btn danger" data-perm-del-slug="${escapeHtml(p.slug)}" data-tooltip="Delete permanently" aria-label="Delete permanently">${ICON_DELETE}</button>`
                : `<button type="button" class="mp-icon-btn" data-sync-slug="${escapeHtml(p.slug)}" data-tooltip="Sync GitHub" aria-label="Sync GitHub">${ICON_SYNC}</button>
                   <button type="button" class="mp-icon-btn" data-edit-slug="${escapeHtml(p.slug)}" data-tooltip="Edit project" aria-label="Edit project">${ICON_EDIT}</button>
                   <button type="button" class="mp-icon-btn danger" data-del-slug="${escapeHtml(p.slug)}" data-tooltip="Move to trash" aria-label="Move to trash">${ICON_DELETE}</button>`
            }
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
      btn.style.opacity = '0.5';
      await syncAdminProject(slug, token);
      await onReloadProjects();
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-del-slug]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.delSlug;
      if (!slug || !window.confirm(`Move "${slug}" to trash?`)) return;
      await deleteAdminProject(slug, token, false);
      await onReloadProjects();
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-restore-slug]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.restoreSlug;
      if (!slug) return;
      await restoreAdminProject(slug, token);
      await onReloadProjects();
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-perm-del-slug]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.permDelSlug;
      if (!slug || !window.confirm(`Permanently delete "${slug}"? This cannot be undone.`)) return;
      await deleteAdminProject(slug, token, true);
      await onReloadProjects();
    });
  });
}

function setCustomSelectValue(containerId: string, value: string): void {
  const root = document.getElementById(containerId);
  if (!root) return;
  root.dataset.value = value;
  const labelEl = root.querySelector<HTMLElement>('.mp-select-label');
  const options = root.querySelectorAll<HTMLButtonElement>('.mp-select-option');
  options.forEach((opt) => {
    const selected = opt.dataset.value === value;
    opt.dataset.selected = String(selected);
    if (selected && labelEl) {
      labelEl.textContent = opt.dataset.label || opt.textContent || value;
    }
  });
}

function setSwitchState(id: string, checked: boolean): void {
  const el = document.getElementById(id);
  if (el) el.setAttribute('aria-checked', String(checked));
}

function initCustomControls(): void {
  document.querySelectorAll<HTMLElement>('.mp-custom-select').forEach((selectEl) => {
    if (selectEl.dataset.bound === '1') return;
    selectEl.dataset.bound = '1';
    const trigger = selectEl.querySelector<HTMLButtonElement>('.mp-select-trigger');
    const options = selectEl.querySelectorAll<HTMLButtonElement>('.mp-select-option');

    trigger?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = selectEl.dataset.open === 'true';
      document.querySelectorAll<HTMLElement>('.mp-custom-select').forEach((el) => {
        el.dataset.open = 'false';
      });
      selectEl.dataset.open = String(!isOpen);
    });

    options.forEach((opt) => {
      opt.addEventListener('click', () => {
        const val = opt.dataset.value ?? '';
        setCustomSelectValue(selectEl.id, val);
        selectEl.dataset.open = 'false';
      });
    });
  });

  document.addEventListener('click', () => {
    document.querySelectorAll<HTMLElement>('.mp-custom-select').forEach((el) => {
      el.dataset.open = 'false';
    });
  });

  document.querySelectorAll<HTMLElement>('.mp-switch').forEach((sw) => {
    if (sw.dataset.bound === '1') return;
    sw.dataset.bound = '1';
    sw.addEventListener('click', () => {
      const current = sw.getAttribute('aria-checked') === 'true';
      sw.setAttribute('aria-checked', String(!current));
    });
  });
}

function renderInstallMethodRows(methods: readonly InstallMethodDto[]): void {
  const list = document.getElementById('install-methods-list');
  if (!list) return;
  const rows = methods.length > 0 ? methods : [{ label: 'npm', command: '' }];
  list.innerHTML = rows
    .map(
      (m, idx) => `
      <div class="mp-install-method-row" style="display: grid; grid-template-columns: 140px 1fr auto; gap: 0.5rem; align-items: center;">
        <input class="mp-control mp-install-label-input" placeholder="Label (npm)" value="${escapeHtml(m.label)}" />
        <input class="mp-control mp-mono mp-install-cmd-input" placeholder="Command (npm install ...)" value="${escapeHtml(m.command)}" />
        <button type="button" class="mp-icon-btn danger mp-remove-install-row" data-row-idx="${idx}" data-tooltip="Remove method" aria-label="Remove method">${ICON_DELETE}</button>
      </div>`,
    )
    .join('');

  list.querySelectorAll<HTMLButtonElement>('.mp-remove-install-row').forEach((btn) => {
    btn.addEventListener('click', () => {
      const current = readInstallMethodRows();
      const idx = Number(btn.dataset.rowIdx ?? -1);
      if (current.length <= 1) {
        renderInstallMethodRows([{ label: 'npm', command: '' }]);
      } else {
        renderInstallMethodRows(current.filter((_, i) => i !== idx));
      }
    });
  });
}

function readInstallMethodRows(): InstallMethodDto[] {
  const rows = document.querySelectorAll<HTMLElement>('.mp-install-method-row');
  const out: InstallMethodDto[] = [];
  rows.forEach((row) => {
    const label = row.querySelector<HTMLInputElement>('.mp-install-label-input')?.value.trim() ?? '';
    const command = row.querySelector<HTMLInputElement>('.mp-install-cmd-input')?.value.trim() ?? '';
    if (label && command) {
      out.push({ label, command });
    }
  });
  return out;
}

function populateProjectForm(p?: LiveProjectDto): void {
  const setVal = (id: string, val: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    if (el) el.value = val;
  };

  setVal('proj-slug', p?.slug ?? '');
  setVal('proj-name', p?.name ?? '');
  setVal('proj-tagline', p?.tagline ?? '');
  setVal('proj-description', p?.customDescription ?? '');
  setCustomSelectValue('proj-category-select', p?.category ?? 'package');
  setCustomSelectValue('proj-status-select', p?.status ?? 'stable');
  setVal('proj-ecosystem', p?.ecosystem ?? 'npm');
  setVal('proj-language', p?.language ?? 'TypeScript');
  setVal('proj-version', p?.version ?? '1.0.0');
  setVal('proj-github', p?.links.github ?? '');
  setVal('proj-landing', p?.links.landingPage ?? '');
  setVal('proj-tags', p?.tags.join(', ') ?? '');
  renderInstallMethodRows(p?.installMethods ?? [{ label: 'npm', command: '' }]);
  setSwitchState('proj-featured-switch', Boolean(p?.featured));
  setSwitchState('proj-private-switch', Boolean(p?.isPrivate));
}

export async function initAdminDashboard(): Promise<void> {
  initCustomControls();

  const gateEl = document.getElementById('admin-auth-gate');
  const appEl = document.getElementById('admin-app-shell');
  const identityEl = document.getElementById('admin-identity-badge');
  const tokenForm = document.getElementById('admin-token-form') as HTMLFormElement | null;
  const tokenInput = document.getElementById('admin-token-input') as HTMLInputElement | null;
  const authErrorEl = document.getElementById('admin-auth-error');

  const activeToken = getSavedToken();
  const session = await checkAdminSession(activeToken);

  if (!session.ok) {
    if (gateEl) gateEl.style.display = 'block';
    if (appEl) appEl.style.display = 'none';

    if (tokenForm && tokenForm.dataset.bound !== '1') {
      tokenForm.dataset.bound = '1';
      tokenForm.addEventListener('submit', async (e) => {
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
    }
    return;
  }

  if (gateEl) gateEl.style.display = 'none';
  if (appEl) appEl.style.display = 'block';
  if (identityEl) {
    identityEl.textContent = `${session.email ?? 'admin'} (${session.method ?? 'auth'})`;
  }

  const reloadProjectsTable = async (): Promise<void> => {
    const res = await fetchAdminProjects(
      {
        page: tableState.page,
        limit: tableState.limit,
        q: tableState.q,
        category: tableState.category,
        includeDeleted: tableState.includeDeleted,
      },
      activeToken,
    );
    if (!res) return;
    renderProjectsTable(
      res.projects,
      res.pagination,
      (proj) => {
        populateProjectForm(proj);
        document.getElementById('project-editor-card')?.scrollIntoView({ behavior: 'smooth' });
      },
      reloadProjectsTable,
      activeToken,
    );
  };

  const refreshFastData = async (): Promise<void> => {
    const [summary, projectsRes, messages, logs] = await Promise.all([
      fetchAnalyticsSummary(activeToken),
      fetchAdminProjects(
        {
          page: tableState.page,
          limit: tableState.limit,
          q: tableState.q,
          category: tableState.category,
          includeDeleted: tableState.includeDeleted,
        },
        activeToken,
      ),
      fetchAdminMessages(activeToken),
      fetchAuditLogs(activeToken),
    ]);

    if (summary && projectsRes) {
      const totalDownloads = summary.topPackages.reduce((acc, p) => acc + p.downloads, 0);
      renderRealtimeAndKpis(summary, projectsRes.pagination.total, totalDownloads);
      renderCharts(summary);

      const countriesEl = document.getElementById('admin-countries-list');
      if (countriesEl) {
        const list = summary.topCountries ?? [];
        countriesEl.innerHTML =
          list.length === 0
            ? '<span style="font-size:0.8rem;color:var(--mp-subtle);">No geo data yet</span>'
            : list
                .map(
                  (c) => `
                  <div class="flex items-center justify-between" style="font-size:0.8rem;padding:0.35rem 0.55rem;border-radius:6px;background:var(--mp-surface-2);">
                    <span class="mp-mono">${escapeHtml(c.country)}</span>
                    <span style="color:var(--mp-muted);">${c.views.toLocaleString()}</span>
                  </div>`,
                )
                .join('');
      }

      const referrersEl = document.getElementById('admin-referrers-list');
      if (referrersEl) {
        const list = summary.topReferrers ?? [];
        referrersEl.innerHTML =
          list.length === 0
            ? '<span style="font-size:0.8rem;color:var(--mp-subtle);">No referrer data yet</span>'
            : list
                .map(
                  (r) => `
                  <div class="flex items-center justify-between" style="font-size:0.8rem;padding:0.35rem 0.55rem;border-radius:6px;background:var(--mp-surface-2);">
                    <span class="mp-mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:140px;">${escapeHtml(r.referrer)}</span>
                    <span style="color:var(--mp-muted);">${r.views.toLocaleString()}</span>
                  </div>`,
                )
                .join('');
      }
    }

    const auditEl = document.getElementById('admin-audit-list');
    if (auditEl) {
      auditEl.innerHTML =
        logs.length === 0
          ? '<p style="color: var(--mp-subtle); font-size: 0.85rem;">No audit events recorded yet.</p>'
          : logs
              .map(
                (l) => `
              <div class="flex items-center justify-between gap-2" style="padding: 0.45rem 0.65rem; border-radius: 8px; background: var(--mp-surface-2); font-size: 0.78rem;">
                <div>
                  <span class="mp-badge" style="margin-right:0.35rem;">${escapeHtml(l.action)}</span>
                  <strong class="mp-mono">${escapeHtml(l.targetSlug)}</strong>
                  <span style="color:var(--mp-subtle);margin-left:0.35rem;">${escapeHtml(l.details)}</span>
                </div>
                <span class="mp-mono" style="color:var(--mp-subtle);white-space:nowrap;">${escapeHtml(l.createdAt.slice(5, 16).replace('T', ' '))}</span>
              </div>`,
              )
              .join('');
    }

    if (projectsRes) {
      renderProjectsTable(
        projectsRes.projects,
        projectsRes.pagination,
        (proj) => {
          populateProjectForm(proj);
          document.getElementById('project-editor-card')?.scrollIntoView({ behavior: 'smooth' });
        },
        reloadProjectsTable,
        activeToken,
      );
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

  const refreshHealthAsync = (): void => {
    void fetchServiceHealth(activeToken).then((health) => {
      const healthEl = document.getElementById('admin-health-list');
      if (!healthEl) return;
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
    });
  };

  // Load core dashboard immediately without blocking on external service pings
  renderInstallMethodRows([{ label: 'npm', command: '' }]);
  refreshHealthAsync();
  await refreshFastData();

  document.getElementById('add-install-method-btn')?.addEventListener('click', () => {
    const current = readInstallMethodRows();
    renderInstallMethodRows([...current, { label: 'pnpm', command: '' }]);
  });

  document.getElementById('admin-show-deleted-switch')?.addEventListener('click', (e) => {
    const sw = e.currentTarget as HTMLElement;
    tableState.includeDeleted = sw.getAttribute('aria-checked') === 'true';
    tableState.page = 1;
    void reloadProjectsTable();
  });

  // Real-time table filters & pagination
  const searchEl = document.getElementById('admin-proj-search') as HTMLInputElement | null;
  let searchDebounce: number | undefined;
  searchEl?.addEventListener('input', () => {
    window.clearTimeout(searchDebounce);
    searchDebounce = window.setTimeout(() => {
      tableState.q = searchEl.value.trim();
      tableState.page = 1;
      void reloadProjectsTable();
    }, 180);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-admin-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      tableState.category = btn.dataset.adminCat ?? 'all';
      tableState.page = 1;
      document.querySelectorAll<HTMLButtonElement>('[data-admin-cat]').forEach((b) => {
        b.setAttribute('data-active', String(b === btn));
      });
      void reloadProjectsTable();
    });
  });

  document.getElementById('admin-prev-page')?.addEventListener('click', () => {
    if (tableState.page > 1) {
      tableState.page -= 1;
      void reloadProjectsTable();
    }
  });

  document.getElementById('admin-next-page')?.addEventListener('click', () => {
    tableState.page += 1;
    void reloadProjectsTable();
  });

  // CLI copy buttons
  document.querySelectorAll<HTMLButtonElement>('[data-copy-cli]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cmd = btn.dataset.copyCli ?? '';
      if (!cmd) return;
      await navigator.clipboard.writeText(cmd);
      const orig = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.textContent = orig;
      }, 1200);
    });
  });

  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(async () => {
    if (document.visibilityState !== 'visible' || !window.location.pathname.startsWith('/admin')) {
      return;
    }
    const summary = await fetchAnalyticsSummary(activeToken);
    if (summary) {
      const totalDownloads = summary.topPackages.reduce((acc, p) => acc + p.downloads, 0);
      const curTotal = Number(document.getElementById('kpi-total-projects')?.textContent ?? '0');
      renderRealtimeAndKpis(summary, curTotal, totalDownloads);
    }
  }, 60_000);

  document.addEventListener(
    'astro:before-preparation',
    () => {
      if (pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    },
    { once: true },
  );

  const projectForm = document.getElementById('admin-project-form') as HTMLFormElement | null;
  const formStatus = document.getElementById('admin-project-status');
  projectForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const getVal = (id: string) =>
      (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null)?.value.trim() ?? '';
    const getSelect = (id: string, fallback: string) =>
      document.getElementById(id)?.dataset.value || fallback;
    const getSwitch = (id: string) =>
      document.getElementById(id)?.getAttribute('aria-checked') === 'true';

    const installMethods = readInstallMethodRows();

    const payload = {
      slug: getVal('proj-slug'),
      name: getVal('proj-name'),
      tagline: getVal('proj-tagline'),
      description: getVal('proj-description'),
      category: getSelect('proj-category-select', 'package'),
      status: getSelect('proj-status-select', 'stable'),
      ecosystem: getVal('proj-ecosystem'),
      language: getVal('proj-language'),
      version: getVal('proj-version') || '1.0.0',
      githubUrl: getVal('proj-github'),
      landingPage: getVal('proj-landing'),
      tags: getVal('proj-tags')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      installMethods,
      featured: getSwitch('proj-featured-switch'),
      isPrivate: getSwitch('proj-private-switch'),
    };

    if (formStatus) formStatus.textContent = 'Saving & syncing GitHub metadata...';
    const res = await upsertAdminProject(payload, activeToken);
    if (res.ok) {
      if (formStatus) formStatus.textContent = `Saved "${payload.name}".`;
      populateProjectForm();
      await refreshFastData();
    } else if (formStatus) {
      formStatus.textContent = res.error ?? 'Failed to save project.';
    }
  });

  document.getElementById('admin-refresh-btn')?.addEventListener('click', () => {
    refreshHealthAsync();
    void refreshFastData();
  });
  document.getElementById('admin-reset-form-btn')?.addEventListener('click', () => populateProjectForm());
}

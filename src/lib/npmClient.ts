export interface NpmPackageSnapshot {
  readonly packageName: string;
  readonly version: string | null;
  readonly weeklyDownloads: number | null;
  readonly fetchedAt: number;
}

const CACHE_KEY = 'fayso_npm_snapshot_v1';
const CACHE_TTL_MS = 15 * 60 * 1000;

function readCache(): Record<string, NpmPackageSnapshot> {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, NpmPackageSnapshot>;
    const now = Date.now();
    const fresh: Record<string, NpmPackageSnapshot> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && now - v.fetchedAt < CACHE_TTL_MS) {
        fresh[k] = v;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function writeCache(map: Record<string, NpmPackageSnapshot>): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export async function fetchNpmSnapshot(packageName: string): Promise<NpmPackageSnapshot | null> {
  const cached = readCache();
  if (cached[packageName]) return cached[packageName];

  const encoded = packageName.startsWith('@')
    ? `@${encodeURIComponent(packageName.slice(1))}`
    : encodeURIComponent(packageName);

  try {
    const [dlRes, regRes] = await Promise.allSettled([
      fetch(`https://api.npmjs.org/downloads/point/last-week/${encoded}`),
      fetch(`https://registry.npmjs.org/${encoded}/latest`),
    ]);

    let weeklyDownloads: number | null = null;
    if (dlRes.status === 'fulfilled' && dlRes.value.ok) {
      const data = (await dlRes.value.json()) as { downloads?: number };
      if (typeof data.downloads === 'number') {
        weeklyDownloads = data.downloads;
      }
    }

    let version: string | null = null;
    if (regRes.status === 'fulfilled' && regRes.value.ok) {
      const data = (await regRes.value.json()) as { version?: string };
      if (typeof data.version === 'string' && data.version.trim()) {
        version = data.version.trim();
      }
    }

    if (weeklyDownloads === null && version === null) return null;

    const snapshot: NpmPackageSnapshot = {
      packageName,
      version,
      weeklyDownloads,
      fetchedAt: Date.now(),
    };

    const nextCache = readCache();
    nextCache[packageName] = snapshot;
    writeCache(nextCache);
    return snapshot;
  } catch {
    return null;
  }
}

export async function fetchAllNpmSnapshots(
  entries: ReadonlyArray<{ readonly slug: string; readonly npmPackage: string }>,
): Promise<Record<string, NpmPackageSnapshot>> {
  const results = await Promise.allSettled(
    entries.map(async (entry) => ({
      slug: entry.slug,
      snapshot: await fetchNpmSnapshot(entry.npmPackage),
    })),
  );

  const output: Record<string, NpmPackageSnapshot> = {};
  for (const res of results) {
    if (res.status === 'fulfilled' && res.value.snapshot) {
      output[res.value.slug] = res.value.snapshot;
    }
  }
  return output;
}

CREATE TABLE IF NOT EXISTS projects (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  ecosystem TEXT NOT NULL,
  language TEXT NOT NULL,
  version TEXT NOT NULL,
  license TEXT NOT NULL DEFAULT 'MIT',
  status TEXT NOT NULL DEFAULT 'stable',
  is_private INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  accent_color TEXT NOT NULL DEFAULT '#3b82f6',
  install_methods_json TEXT NOT NULL DEFAULT '[]',
  quick_start TEXT NOT NULL DEFAULT '',
  features_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  landing_page TEXT,
  github_url TEXT NOT NULL,
  docs_url TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS package_stats (
  slug TEXT PRIMARY KEY,
  total_downloads INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS weekly_downloads (
  slug TEXT NOT NULL,
  week_start TEXT NOT NULL,
  downloads INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (slug, week_start)
);

CREATE TABLE IF NOT EXISTS daily_analytics (
  date TEXT PRIMARY KEY,
  page_views INTEGER NOT NULL DEFAULT 0,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS visitor_daily_dedup (
  date TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  PRIMARY KEY (date, visitor_hash)
);

CREATE TABLE IF NOT EXISTS active_sessions (
  session_id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS github_cache (
  repo TEXT PRIMARY KEY,
  description TEXT,
  stars INTEGER NOT NULL DEFAULT 0,
  forks INTEGER NOT NULL DEFAULT 0,
  latest_tag TEXT,
  language TEXT,
  license TEXT,
  readme_markdown TEXT,
  default_branch TEXT NOT NULL DEFAULT 'main',
  fetched_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS country_stats (
  date TEXT NOT NULL,
  country TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, country)
);

CREATE TABLE IF NOT EXISTS referrer_stats (
  date TEXT NOT NULL,
  referrer TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, referrer)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_slug TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

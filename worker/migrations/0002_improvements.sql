ALTER TABLE projects ADD COLUMN deleted_at TEXT;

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

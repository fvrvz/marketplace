import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const projects = sqliteTable('projects', {
  slug: text('slug').primaryKey(),
  name: text('name').notNull(),
  tagline: text('tagline').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull(),
  ecosystem: text('ecosystem').notNull(),
  language: text('language').notNull(),
  version: text('version').notNull(),
  license: text('license').notNull().default('MIT'),
  status: text('status').notNull().default('stable'),
  isPrivate: integer('is_private').notNull().default(0),
  featured: integer('featured').notNull().default(0),
  accentColor: text('accent_color').notNull().default('#3b82f6'),
  installMethodsJson: text('install_methods_json').notNull().default('[]'),
  quickStart: text('quick_start').notNull().default(''),
  featuresJson: text('features_json').notNull().default('[]'),
  tagsJson: text('tags_json').notNull().default('[]'),
  landingPage: text('landing_page'),
  githubUrl: text('github_url').notNull(),
  docsUrl: text('docs_url'),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const packageStats = sqliteTable('package_stats', {
  slug: text('slug').primaryKey(),
  totalDownloads: integer('total_downloads').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

export const weeklyDownloads = sqliteTable(
  'weekly_downloads',
  {
    slug: text('slug').notNull(),
    weekStart: text('week_start').notNull(),
    downloads: integer('downloads').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.slug, table.weekStart] })],
);

export const dailyAnalytics = sqliteTable('daily_analytics', {
  date: text('date').primaryKey(),
  pageViews: integer('page_views').notNull().default(0),
  uniqueVisitors: integer('unique_visitors').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

export const visitorDailyDedup = sqliteTable(
  'visitor_daily_dedup',
  {
    date: text('date').notNull(),
    visitorHash: text('visitor_hash').notNull(),
  },
  (table) => [primaryKey({ columns: [table.date, table.visitorHash] })],
);

export const activeSessions = sqliteTable('active_sessions', {
  sessionId: text('session_id').primaryKey(),
  path: text('path').notNull(),
  referrer: text('referrer').notNull().default(''),
  lastSeenAt: integer('last_seen_at').notNull(),
});

export const githubCache = sqliteTable('github_cache', {
  repo: text('repo').primaryKey(),
  description: text('description'),
  stars: integer('stars').notNull().default(0),
  forks: integer('forks').notNull().default(0),
  latestTag: text('latest_tag'),
  language: text('language'),
  license: text('license'),
  readmeMarkdown: text('readme_markdown'),
  defaultBranch: text('default_branch').notNull().default('main'),
  fetchedAt: integer('fetched_at').notNull(),
});

export const contactMessages = sqliteTable('contact_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  createdAt: text('created_at').notNull(),
});

export const countryStats = sqliteTable(
  'country_stats',
  {
    date: text('date').notNull(),
    country: text('country').notNull(),
    views: integer('views').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.date, table.country] })],
);

export const referrerStats = sqliteTable(
  'referrer_stats',
  {
    date: text('date').notNull(),
    referrer: text('referrer').notNull(),
    views: integer('views').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.date, table.referrer] })],
);

export const auditLogs = sqliteTable('audit_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  targetSlug: text('target_slug').notNull(),
  details: text('details').notNull().default(''),
  createdAt: text('created_at').notNull(),
});

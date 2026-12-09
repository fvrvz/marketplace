import { sql } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import { projects } from '../db/schema';

interface SeedProject {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  category: 'package' | 'ui-kit' | 'saas' | 'app';
  ecosystem: string;
  language: string;
  version: string;
  license: string;
  status: 'stable' | 'beta' | 'coming-soon';
  isPrivate: number;
  featured: number;
  accentColor: string;
  installMethods: Array<{ label: string; command: string }>;
  quickStart: string;
  features: string[];
  tags: string[];
  landingPage?: string;
  githubUrl: string;
}

const DEFAULT_PROJECTS: readonly SeedProject[] = [
  {
    slug: 'nostyle-css',
    name: 'NoStyle CSS',
    tagline: 'Lightweight, utility-first CSS framework with zero JavaScript.',
    description: 'Use it like Tailwind — ship it lean. Built for developers who want clean defaults, CSS variable theming (--ns-*), PurgeCSS tree-shaking, and an ~8 KB gzipped footprint.',
    category: 'ui-kit',
    ecosystem: 'npm',
    language: 'CSS / PostCSS',
    version: '2.0.2',
    license: 'MIT',
    status: 'stable',
    isPrivate: 0,
    featured: 1,
    accentColor: '#3b82f6',
    installMethods: [
      { label: 'npm', command: 'npm install @fayso/nostyle-css' },
      { label: 'pnpm', command: 'pnpm add @fayso/nostyle-css' },
    ],
    quickStart: "import '@fayso/nostyle-css';",
    features: ['Tailwind-like utility class API', 'Zero JavaScript runtime', 'CSS variable theming', 'PurgeCSS tree-shaking'],
    tags: ['css', 'utility-first', 'ui-kit', 'npm'],
    landingPage: 'https://nostylecss.byfaraaz.com',
    githubUrl: 'https://github.com/fvrvz/nostyle-css',
  },
  {
    slug: 'profilease',
    name: 'ProfilEase',
    tagline: 'Instant professional portfolio & appointment booking platform on Cloudflare Workers.',
    description: 'Multi-tenant portfolio & appointment scheduler for doctors, teachers, coaches, and therapists with Cloudflare D1, R2, and automated email notifications.',
    category: 'saas',
    ecosystem: 'angular',
    language: 'Angular / Hono / D1',
    version: '1.7.8',
    license: 'MIT',
    status: 'stable',
    isPrivate: 0,
    featured: 1,
    accentColor: '#0d9488',
    installMethods: [{ label: 'Live', command: 'https://profilease.byfaraaz.com' }],
    quickStart: '',
    features: ['Region-aware appointment booking', 'Cloudflare D1 & R2 storage', 'Practitioner portal & analytics', 'Custom subdomains'],
    tags: ['saas', 'angular', 'cloudflare', 'appointments'],
    landingPage: 'https://profilease.byfaraaz.com',
    githubUrl: 'https://github.com/fvrvz/profilease',
  },
  {
    slug: 'ed-ai',
    name: 'EdAI',
    tagline: 'AI-powered campus management, attendance, and learning assistant.',
    description: 'Cross-platform Expo + React Native Web + Cloudflare Workers campus platform with RAG document Q&A, quizzes, attendance, and billing.',
    category: 'app',
    ecosystem: 'react',
    language: 'Expo / Hono / D1',
    version: '1.0.5',
    license: 'MIT',
    status: 'stable',
    isPrivate: 0,
    featured: 1,
    accentColor: '#6366f1',
    installMethods: [{ label: 'Web App', command: 'https://edai.byfaraaz.com/app' }],
    quickStart: '',
    features: ['Desktop & mobile responsive UI', 'AI document RAG chat', 'Attendance & leave workflows', 'Cloudflare Workers + D1'],
    tags: ['expo', 'ai', 'edtech', 'cloudflare'],
    landingPage: 'https://edai.byfaraaz.com',
    githubUrl: 'https://github.com/fvrvz/ed-ai',
  },
  {
    slug: 'authforest',
    name: 'AuthForest',
    tagline: 'Multi-tenant OAuth2, OIDC, and session authentication service.',
    description: 'Self-hostable identity provider with RBAC, organizations, passkeys, and clean admin console.',
    category: 'saas',
    ecosystem: 'typescript',
    language: 'TypeScript / Svelte',
    version: '1.0.0',
    license: 'MIT',
    status: 'stable',
    isPrivate: 0,
    featured: 0,
    accentColor: '#10b981',
    installMethods: [{ label: 'Repo', command: 'git clone https://github.com/fvrvz/authforest.git' }],
    quickStart: '',
    features: ['OAuth2 & OIDC flows', 'Multi-tenant organizations', 'Role-based access control'],
    tags: ['auth', 'oauth2', 'oidc', 'security'],
    githubUrl: 'https://github.com/fvrvz/authforest',
  },
  {
    slug: 'gologger',
    name: 'GoLogger',
    tagline: 'Structured, zero-allocation leveled logger for Go microservices.',
    description: 'Fast, ergonomic Go logging library with JSON and colorized console formatters.',
    category: 'package',
    ecosystem: 'go',
    language: 'Go',
    version: '1.1.0',
    license: 'MIT',
    status: 'stable',
    isPrivate: 0,
    featured: 0,
    accentColor: '#06b6d4',
    installMethods: [{ label: 'go get', command: 'go get github.com/fvrvz/gologger' }],
    quickStart: '',
    features: ['Zero-allocation hot path', 'JSON & pretty console output', 'Context-aware fields'],
    tags: ['go', 'logging', 'cli', 'package'],
    githubUrl: 'https://github.com/fvrvz/gologger',
  },
  {
    slug: 'mockease',
    name: 'MockEase',
    tagline: 'Instant REST API mocking and schema-driven fixture server.',
    description: 'Spin up realistic mock APIs from JSON or OpenAPI specs in seconds.',
    category: 'saas',
    ecosystem: 'typescript',
    language: 'TypeScript',
    version: '1.0.0',
    license: 'MIT',
    status: 'stable',
    isPrivate: 0,
    featured: 0,
    accentColor: '#f59e0b',
    installMethods: [{ label: 'Repo', command: 'git clone https://github.com/fvrvz/mockease.git' }],
    quickStart: '',
    features: ['Zero-config mock endpoints', 'Custom latency & status simulation', 'Request inspector'],
    tags: ['api', 'mocking', 'devtools'],
    githubUrl: 'https://github.com/fvrvz/mockease',
  },
  {
    slug: 'notease',
    name: 'Notease',
    tagline: 'Minimalist markdown workspace and encrypted personal knowledge base.',
    description: 'Fast keyboard-first note taking with instant full-text search and cloud sync.',
    category: 'app',
    ecosystem: 'typescript',
    language: 'TypeScript',
    version: '1.0.0',
    license: 'MIT',
    status: 'stable',
    isPrivate: 0,
    featured: 0,
    accentColor: '#8b5cf6',
    installMethods: [{ label: 'Repo', command: 'git clone https://github.com/fvrvz/notease.git' }],
    quickStart: '',
    features: ['Markdown & code blocks', 'Keyboard-first navigation', 'Clean dark/light themes'],
    tags: ['notes', 'markdown', 'productivity'],
    githubUrl: 'https://github.com/fvrvz/notease',
  },
];

let seededInMemory = false;

export async function ensureSeededProjects(db: DrizzleD1Database<typeof schema>): Promise<void> {
  if (seededInMemory) return;
  const countRes = await db
    .select({ count: sql<number>`count(*)` })
    .from(projects)
    .get();
  if ((countRes?.count ?? 0) > 0) {
    seededInMemory = true;
    return;
  }

  const now = new Date().toISOString();
  for (const item of DEFAULT_PROJECTS) {
    await db
      .insert(projects)
      .values({
        slug: item.slug,
        name: item.name,
        tagline: item.tagline,
        description: item.description,
        category: item.category,
        ecosystem: item.ecosystem,
        language: item.language,
        version: item.version,
        license: item.license,
        status: item.status,
        isPrivate: item.isPrivate,
        featured: item.featured,
        accentColor: item.accentColor,
        installMethodsJson: JSON.stringify(item.installMethods),
        quickStart: item.quickStart,
        featuresJson: JSON.stringify(item.features),
        tagsJson: JSON.stringify(item.tags),
        landingPage: item.landingPage ?? null,
        githubUrl: item.githubUrl,
        docsUrl: null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
  }
  seededInMemory = true;
}

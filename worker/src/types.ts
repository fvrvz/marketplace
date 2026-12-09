import type { Context } from 'hono';

export interface Env {
  marketplace_db: D1Database;
  ALLOWED_ORIGINS: string;
  CONTACT_FROM_EMAIL: string;
  CONTACT_TO_EMAIL: string;
  RESEND_API_KEY?: string;
  ADMIN_API_KEY?: string;
  GITHUB_TOKEN?: string;
  GITHUB_WEBHOOK_SECRET?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
}

export interface AdminIdentity {
  readonly method: 'cf-access' | 'bearer';
  readonly email: string;
}

export interface AppVariables {
  admin?: AdminIdentity;
}

export type HonoEnv = { Bindings: Env; Variables: AppVariables };
export type AppContext = Context<HonoEnv>;

export interface InstallMethodDto {
  readonly label: string;
  readonly command: string;
}

export interface VisualUrls {
  readonly primary: string;
  readonly fallback: string;
}

export interface ProjectDto {
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly customDescription: string;
  readonly descriptionSource: 'github' | 'custom';
  readonly category: 'package' | 'ui-kit' | 'saas' | 'app';
  readonly ecosystem: string;
  readonly language: string;
  readonly version: string;
  readonly license: string;
  readonly status: 'stable' | 'beta' | 'coming-soon';
  readonly isPrivate: boolean;
  readonly featured: boolean;
  readonly accentColor: string;
  readonly installMethods: readonly InstallMethodDto[];
  readonly quickStart: string;
  readonly features: readonly string[];
  readonly tags: readonly string[];
  readonly links: {
    readonly landingPage?: string;
    readonly github: string;
    readonly docs?: string;
  };
  readonly visuals: VisualUrls;
  readonly github: {
    readonly repo: string | null;
    readonly stars: number;
    readonly forks: number;
    readonly latestTag: string | null;
    readonly defaultBranch: string;
  };
  readonly stats: {
    readonly total: number;
    readonly weekly: readonly { readonly week: string; readonly count: number }[];
  };
  readonly deletedAt?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

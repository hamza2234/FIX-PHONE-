export interface Env {
  DB: D1Database;
  CONTENT: R2Bucket;
  /** Read-only handle on the legacy library bucket, used by the one-off import. */
  CONTENT_LEGACY?: R2Bucket;
  QUOTA: DurableObjectNamespace;
  ENVIRONMENT: string;
  INTERNAL_TOKEN: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  EXTRA_ORIGINS?: string;
  CONTENT_KEK: string;
}

export interface AuthUser {
  id: string;
  email: string;
  role: string;
}

export interface AppEnv {
  Bindings: Env;
  Variables: {
    user: AuthUser;
    sid: string;
  };
}

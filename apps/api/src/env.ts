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
  /** The deployed UI. Missing under test, where nothing is served as an asset. */
  ASSETS?: Fetcher;
  /** Cloudflare stamps a fresh id on every deploy; that is what the app watches. */
  CF_VERSION_METADATA?: { id: string };
  /** Workers AI: the assistant's brain, no server of our own. */
  AI?: { run: (model: string, input: unknown) => Promise<unknown> };
  /** Pins one open-weights model; the built-in chain is used when unset. */
  AI_MODEL?: string;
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

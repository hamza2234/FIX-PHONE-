export interface Env {
  DB: D1Database;
  CONTENT: R2Bucket;
  QUOTA: DurableObjectNamespace;
  ENVIRONMENT: string;
  INTERNAL_TOKEN: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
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

export interface Env {
  DB: D1Database;
  CONTENT: R2Bucket;
  QUOTA: DurableObjectNamespace;
  ENVIRONMENT: string;
  INTERNAL_TOKEN: string;
  AUTH_JWT_KEY: string;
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

export interface Env {
  DB: D1Database;
  CONTENT: R2Bucket;
  QUOTA: DurableObjectNamespace;
  ENVIRONMENT: string;
  INTERNAL_TOKEN: string;
}

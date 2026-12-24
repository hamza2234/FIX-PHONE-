# فكس فون — notes for future sessions

## Layout
- `apps/api` — Cloudflare Worker (Hono). `src/auth.ts` builds better-auth, `src/routes/*` are mounted from `src/app.ts`, `src/lib/*` holds pure logic with unit tests.

## Conventions that matter
- Identity belongs to better-auth. Do not reintroduce a `users` table; links to a user are plain `TEXT user_id` columns.
- Regenerate the auth schema after changing `src/auth.ts` options: `npm run auth:schema` (rewrites `migrations/0003_better_auth.sql`). Migration order is `0001_init` → `0002_catalog` → `0003_better_auth`.
- Device binding: the hook in `src/auth.ts` reads `x-device-id` first, then the body. better-auth strips unknown keys from the sign-in body, so clients must send the header there.
- Media never exposes `r2_key` or keys to clients; `/v1/media/:itemId` decrypts server-side with `CONTENT_KEK`.
- Owners and admins bypass quota limits; everyone else is bounded by `quota_policies` via the `QuotaObject` Durable Object.

## Tests
- `npm test` runs unit tests plus real Worker integration tests (`test/api.integration.test.ts`) through `@cloudflare/vitest-pool-workers`.
- Integration setup lives in `vitest.config.ts`: migrations are injected as `SQL_INIT`/`SQL_CATALOG`/`SQL_AUTH` string bindings (the pool cannot resolve `?raw`), `isolatedStorage` is false so state survives across tests in a file, and rate limiting is disabled when `ENVIRONMENT=test`.
- Apply migrations in tests statement by statement; `env.DB.exec` crashes in this pool version.

## Do not touch
- `hamza2234/Bluesky` and branch `fixphone-isolated` (must stay at `6411dd1`). Work only on `fix-phone`.

# فكس فون — notes for future sessions

## Layout
- `apps/api` — Cloudflare Worker (Hono). `src/auth.ts` builds better-auth, `src/routes/*` are mounted from `src/app.ts`, `src/lib/*` holds pure logic with unit tests.

## Conventions that matter
- Identity belongs to better-auth. Do not reintroduce a `users` table; links to a user are plain `TEXT user_id` columns.
- Regenerate the auth schema after changing `src/auth.ts` options: `npm run auth:schema` (rewrites `migrations/0003_better_auth.sql`). Migration order is `0001_init` → `0002_catalog` → `0003_better_auth`.
- Device binding: the hook in `src/auth.ts` reads `x-device-id` first, then the body. better-auth strips unknown keys from the sign-in body, so clients must send the header there.
- Media never exposes `r2_key` or keys to clients; `/v1/media/:itemId` decrypts server-side with `CONTENT_KEK`.
- Owners and admins bypass quota limits; everyone else is bounded by `quota_policies` via the `QuotaObject` Durable Object.
- Device slots are per-plan (`plans.max_devices`); staff get 10 so the owner can stay signed in on the dashboard and a phone at once. Failing that check returns `403 device_already_bound`.

## Production stack (live)
- Worker `fixphone-gate` → `https://fixphone-gate.hmzzhproxy29127.workers.dev`; config `apps/api/wrangler.prod.jsonc`.
- D1 `fixphone-gate-db`, R2 `fixphone-gate-content` (`CONTENT`, encrypted writes) and `s-finder` (`CONTENT_LEGACY`, read-only legacy library).
- The real library lives under the `clean/` prefix of `s-finder`: 16,626 files / ~106 GB, imported into `items` with `storage='legacy'`. Everything else in that bucket is unindexed junk.

## Tests
- `npm test` runs unit tests plus real Worker integration tests (`test/api.integration.test.ts`) through `@cloudflare/vitest-pool-workers`.
- Integration setup lives in `vitest.config.ts`: migrations are injected as `SQL_INIT`/`SQL_CATALOG`/`SQL_AUTH` string bindings (the pool cannot resolve `?raw`), `isolatedStorage` is false so state survives across tests in a file, and rate limiting is disabled when `ENVIRONMENT=test`.
- Apply migrations in tests statement by statement; `env.DB.exec` crashes in this pool version.

## Do not touch
- `hamza2234/Bluesky` and branch `fixphone-isolated` (must stay at `6411dd1`). Work only on `fix-phone`.

## Compat library (شاشات / بطاريات / آيسيات / لاصقات)

Flow in `apps/web/index.html`: `home → التوافقات` shows a **brand grid with logos**
(`/v1/catalog/compat/brands`), tapping a brand opens its device list
(`/v1/catalog/compat/devices?brand=`), and tapping a device renders one section per
part category with the **overlapping devices** of each part
(`/v1/catalog/compat/device?id=`). The brand grid search box also searches devices
across all brands once the query reaches 2 characters.

Gotchas learned the hard way:
- Every element referenced as `$("id").addEventListener(...)` must still exist in the
  markup; a single stale id throws during boot and silently kills every listener
  registered after it (the lists then stay on skeletons forever).
- Search boxes need request-sequence guards (`cdSeq`/`devSeq`/`hitSeq`) and mode
  guards in `.then` handlers, otherwise a slow earlier response overwrites a newer one.
- `migrations/0005_brand_normalisation.sql` reassigns devices that the compat import
  filed under a sibling brand (Oppo under Realme, Tecno under Infinix, Honor under
  Huawei, Redmi/POCO under Xiaomi).

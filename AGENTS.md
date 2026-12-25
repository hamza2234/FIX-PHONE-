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

## Compat library (mirrors the PhoneX app 1:1)

The shipped screen is a straight port of the app's `CompatScreen`, backed by the
canonical rows in `compat_rows` / `compat_brands` (`migrations/0006_compat_library.sql`,
1,255 rows / 15 brands: SCREEN 886, BATTERY 196, GLASS 155, INCASSABLE 19).

- One row = one component + every phone model that fits it (`models` is a JSON array).
  Never split a row into per-model cards; the chips are the compatible models.
- `GET /v1/catalog/compat/library/brands` → `{key,label,members,rows}`. `members` holds
  brands folded into another one (Xiaomi → Redmi/Poco, Infinix → Tecno) so they are not
  separate cards.
- `GET /v1/catalog/compat/library/types?brand=` → what the brand carries, in display order.
- `GET /v1/catalog/compat/library/pool?brand=&type=` → the whole pool (client searches it).
- `GET /v1/catalog/compat/library/search?q=&brand=&type=` → server-side scoring fallback.
- Ranking is `src/lib/compat-search.ts`, a port of the app's `compat-search.ts`
  (`normAr`, `words`, `wordQuality`, `compatScore`, `compatRowScore`): word-prefix score,
  digits only start a word (`5` matches `5a` but never `50`), strict rows (≤3) win outright,
  otherwise loose matches fill in, then dedupe by brand+type+sub+models.
- UI rules kept from the app: type tabs preselect the first available type, no results
  before 2 characters, cards capped at 80 with "تُعرض الأولى N من M", only the matched
  models are shown plus an "N أخرى" expander, and the first row carries ★ الأقرب.

Gotchas learned the hard way:
- Every element referenced as `$("id").addEventListener(...)` must still exist in the
  markup; a single stale id throws during boot and silently kills every listener
  registered after it (the lists then stay on skeletons forever). `SCREENS` must match the
  `<section class="screen">` ids exactly — a stale entry kills `show()`.
- Search boxes need request-sequence guards (`poolSeq`/`devSeq`) and mode guards in
  `.then` handlers, otherwise a slow earlier response overwrites a newer one.
- Brand logos are plain `<img>` without `loading="lazy"`: lazy images inside a screen that
  is still `display:none` never load and fall back to the letter monogram.
- `migrations/0005_brand_normalisation.sql` still reassigns schematic devices that an older
  compat import filed under a sibling brand (Oppo under Realme, Tecno under Infinix, Honor
  under Huawei, Redmi/POCO under Xiaomi); the `compat_rows` library is unaffected.

## Original app map (read-only reference)
`https://story-api.hmzzhproxy29127.workers.dev` serves the app from D1 `story-db`:
`story_compat` (same 1,255 rows, re-imported here) and `story_schem_index` (16,626 files).
The app ranks rows client-side with a module-level cache per `brand|type`; `bulk=1`
prefetches SCREEN, then BATTERY, then GLASS in the background.

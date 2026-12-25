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

## Where the app's data actually comes from (verified)

PhoneX 1.0.13 (`xapp-releases/public/PhoneX-1.0.13-release.apk`) talks to
`https://x-app-api.hmzzhproxy29127.workers.dev` and uses:

- `/v1/data/compat/full` → `compatFullCatalog` + `compatBrandList`; the worker reads
  `env.MIRROR` = D1 **`phonex-mirror`**, `docs` table, `collection='compatibility'`
  (1,256 docs) and `collection='brands'` (15), then layers `x-app-db.x_compat_edits`
  (28 owner corrections; 8 deletions, 14 replacements, 6 additions).
- `/v1/data/compat/open`, `/search`, `/version`, `/v1/data/brands` for the smaller reads.
- `assets/flutter_assets/assets/compat/catalog.json` ships inside the APK as the offline
  copy: version `28:2026-10-24T14:31:52.200Z`, 1,254 records — the same rows, and the
  brands/brand-logo assets live next to it.

`story-db.story_compat` is a legacy copy of those same rows (the desktop "story" product);
it is NOT the source of truth. Import from the mirror + edits, then diff against the APK
bundle (`apk → assets/compat/catalog.json`) as an independent check.

The mirror also holds `collection='compatibility_search'` — 1,634 per-model docs with
LCD panel / battery code / IC / flex / cover and the phones each part fits (8,698 links).
That is the data behind the model pages, and it is not part of the type rows.

## Compat library (mirrors the PhoneX app 1:1)

1. `compat_rows` + `compat_brands` — rebuilt straight from the mirror by
   `0011_compat_rows_from_mirror.sql` (one row per source doc, 1,254 after the owner's
   edits), types in display order (SCREEN, BATTERY, GLASS, INCASSABLE). One row = one
   component plus every phone that fits it (`models` is a JSON array).
   Never merge rows that share a phone list: the source keeps one row per part, and the
   itel file alone has b_07itel_289..299 all listing "smart 7" — merging them hid most of
   the catalog. `migrations/0006` (the older hand-cleaned import) is superseded.
2. `compat_model_docs` (`migrations/0007_compat_models.sql`) — the per-model breakdown,
   stored as the original doc JSON with `search_text` as the haystack.
3. `migrations/0010_compat_sub_brands.sql` — the six virtual sub-brands the app derives
   (Redmi, Poco, Oppo, Honor, iQOO, Tecno) plus the Xiaomi/Infinix groups. Browsing a
   **parent** brand hides its sub-brand rows (`SUB_BRAND_EXCLUDE`); browsing a sub-brand
   keeps only rows whose models mention its keyword. Xiaomi 349 = 87 parent + 175 Redmi +
   87 Poco.

Endpoints: `/v1/catalog/compat/library/{brands,types,pool,search}` (type rows, brand may be
a sub-brand key), `/v1/catalog/compat/models?q=&brand=&type=` (model search **and** listing:
with a `brand` and no `q` it returns every model of that brand, dedupes `Redmi 9A` vs
`Xiaomi Redmi 9A`, and carries `counts.{lcd,battery,ic,flex,cover}`),
`/v1/catalog/compat/model-types?brand=` (how many models carry each part kind — the type
tabs), `/v1/catalog/compat/model?id=|name=` (every part of one model: the part rows that
list it **plus** its doc parts), `/v1/catalog/compat/search-rows?q=&brand=` (one complete
row per hit, union of both sources).

The two compat sources only overlap partly, so search must read both: `compat_rows` says a
part fits phones X,Y,Z (up to 50 models per row) while `compat_model_docs` says model M has
parts A,B (3.3 phones per part on average, 339 empty). Searching a phone name in the app
returns part rows — 11 results for an itel screen shared by 11 part numbers — so
`search-rows` reads rows whose phone list matches **and** doc parts of matching models.
Identical phone lists are collapsed per query and the card states how many parts carry
them (`variants`), otherwise the same 24-phone list repeats 11 times. Type tabs map the two
vocabularies through `TYPE_FAMILY` (rows say SCREEN/GLASS, docs say LCD/COVER).

Row-only phones: a phone can exist in `compat_rows` with no doc at all — `smart 9`, `smart 9
hd`, `camon 17`, `itel a05s`, hundreds more. `rowOnlyIndex()` files those names under a
brand before browsing: a name that carries a brand word (`itel a05s`) belongs to that brand;
a name with no brand word belongs to the brand that is the only user of its series word
(`smart` → Infinix, `galaxy` → Samsung, `spark`/`pop`/`camon` → Infinix group). Shared series
words (`note`, `g10`, `c20`) claim nothing. Rows mix brands, so the name decides — never the
`brand` column of the row it sits in, which is how `hot 30i` would land under Itel. Brand
cards and the brand screen both count these phones; they have no `id`, so the UI opens them
through `/catalog/compat/model?name=`. Grouped base brands also answer to their sub-brand
words, ungrouped brands answer only to themselves.

UI: the brand grid states **model** counts (`compat_model_docs`, the app's
`compatibility_search`), not part-row counts — Xiaomi 336, Realme 319, Infinix 198,
Samsung 168, Huawei 128, Vivo 127, Motorola 115, Itel 86, OnePlus 46, Nokia 32, Lenovo 31,
LG 25, Sony 22. A parent's count includes its sub-brand models, so the group card and the
brand screen agree. Inside a brand: type tabs from `model-types`, then the model list, then
the per-model part page. Brands with no model docs at all (ZTE, Google, Reno, Meizu, iQOO)
fall back to the part-row view (`library/types` + `library/pool`) and their card says
"قطعة" instead of "موديل". `0014_compat_extra_brands.sql` adds Lenovo and LG, which exist
only in `compatibility_search`.

Gotchas learned the hard way:
- Every element referenced as `$("id").addEventListener(...)` must exist in the markup; one
  stale id throws during boot and kills every listener after it. `SCREENS` must match the
  `<section class="screen">` ids exactly.
- `api()` passes `cache: "no-store"`: a cached JSON reply shows stale counts next to fresh
  ones (the model list updated while the grid still showed old numbers).
- Search boxes need request-sequence guards (`poolSeq`/`modelSeq`/`devSeq`) and mode guards
  in `.then` handlers, otherwise a slow earlier response overwrites a newer one.
- Brand logos are plain `<img>` without `loading="lazy"`: lazy images inside a hidden screen
  never load and fall back to the letter monogram.
- `button.chip` must not use `font: inherit`; it resets the 11px size and blows the chips up.
- Do not dedupe the catalog in search or on import: identical-looking rows are different
  parts. `src/lib/compat-search.ts` only scores and sorts now.
- Scraped noise must be stripped on import: 11+ char mixed-case video ids, and
  `(bn56)`/`model:bn56` aliases that only repeat the part code.
- The 1.1 MB model migration cannot be injected as a vitest binding (workerd crashes with a
  hash-index error); tests create `compat_model_docs` and insert two fixtures instead.

## Original app map (read-only reference)
`https://story-api.hmzzhproxy29127.workers.dev` serves the app from D1 `story-db`:
`story_compat` (same 1,255 rows, re-imported here) and `story_schem_index` (16,626 files).
The app ranks rows client-side with a module-level cache per `brand|type`; `bulk=1`
prefetches SCREEN, then BATTERY, then GLASS in the background.

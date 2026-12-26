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
- One account per handset. `device_bindings` holds `device_id` plus `fp_hash`/`ip_hash`; browser clients send `x-device-fp` (a hash of the handset profile, not the id) because a browser can mint a fresh id at will. `bindDevice` refuses a phone whose fingerprint already owns another account (`409 device_claimed`), and `/v1/device/check` reports the claim with a masked label so the login screen can explain the block before a password is typed.
- Sign-ups are throttled in `signup_attempts`: 3 per hour per IP and 3 per hour per device (`migrations/0017`/`0018`).
- The account key is the phone as text: `<digits>@phone.local`. Sign-up asks for a country (`apps/web/index.html` ships 247 of them with dialling codes) and stores it in `user.country` (`migrations/0020`). A number from any country is stored as `<dial><national>`, but Iraq keeps the digits exactly as typed, because every account made before the country list existed is keyed that way.
- Production's `d1_migrations` ledger was empty past 0005 while the schema was already up to date, so `wrangler d1 migrations apply` (run by `.github/workflows/deploy.yml` before every deploy) failed and the deploy never ran. The ledger is now backfilled to 0020 and `migrations list --remote` reports "No migrations to apply"; keep it that way by applying migrations in the same operation as the code that needs them. A sign-up 500 of "no such table: signup_attempts" was this drift, which is why the sign-up throttle now fails open. Note that the repository has no `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` secrets, so `deploy-api` skips every deploy with a warning: production is deployed by hand with `npx wrangler deploy --config wrangler.prod.jsonc`, and whoever deploys has to run `npx wrangler d1 migrations apply fixphone-gate-db --remote --config wrangler.prod.jsonc` first.
- The phone mirrors production, not the repo: the Android shell opens the live Worker URL on every launch, so a deployed change shows up without a new APK. `GET /v1/app/build` returns Cloudflare's deployment id (`CF_VERSION_METADATA`), and the page reloads itself when that id differs from the one it booted with — on focus, on the shell's `onResume` (via `window.fpCheckBuild`) and every 45s. Deploy with `npx wrangler deploy -c wrangler.prod.jsonc`; the bundled copy under `apps/android/.../assets/www` is only the offline fallback and needs a rebuilt APK.
- Catalog reads go through `meterCatalog` (`src/middleware/meter-catalog.ts` + `request_buckets`, `migrations/0019`): 300 requests/hour and 1,500/day per account, and at most 4 compat snapshots per day. Staff are exempt. Over-budget calls answer `429 too_much_traffic` with `retry_after`.

## Production stack (live)
- Worker `fixphone-gate` → `https://fixphone-gate.hmzzhproxy29127.workers.dev`; config `apps/api/wrangler.prod.jsonc`.
- D1 `fixphone-gate-db`, R2 `fixphone-gate-content` (`CONTENT`, encrypted writes) and `s-finder` (`CONTENT_LEGACY`, read-only legacy library).
- The real library lives under the `clean/` prefix of `s-finder`: 16,626 files / ~106 GB, imported into `items` with `storage='legacy'`. Everything else in that bucket is unindexed junk.

## Tests
- `npm test` runs unit tests plus real Worker integration tests (`test/api.integration.test.ts`) through `@cloudflare/vitest-pool-workers`.
- Integration setup lives in `vitest.config.ts`: migrations are injected as `SQL_INIT`/`SQL_CATALOG`/`SQL_AUTH` string bindings (the pool cannot resolve `?raw`), `isolatedStorage` is false so state survives across tests in a file, and rate limiting is disabled when `ENVIRONMENT=test`.
- Apply migrations statement by statement; `env.DB.exec` crashes in this pool version. When adding a migration that integration tests exercise, add its SQL to `vitest.config.ts` as a `SQL_*` binding and `applySql` it in the setup.
- Client-side: `apps/android/app/src/main/assets/www/index.html` is a byte-for-byte copy of `apps/web/index.html` and is the offline fallback. Copy it after every web edit or the APK goes blank without a network.
- The icon is generated, not drawn by hand: `python3 apps/web/scripts/make-icon.py` writes `apps/web/assets/icon*.png|svg`, the launcher mipmaps and the adaptive-icon vectors. Change the geometry constants in that script and re-run; never edit the PNGs.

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
through `/catalog/compat/model?name=`. A base brand also answers to its sub-brand words when
they share a group or the same catalogue file (Xiaomi→Redmi/Poco, Infinix→Tecno,
Vivo→iQOO); every `rowOnlyIndex()` bucket is keyed by the brand key, so a sub-brand owns its
own names as well (`iqoo z9` is listed under iQOO even though the parent claimed it too).

Counting is shared state, so both paths must use the same key: docs are deduped with
`dedupeKey(brand, model)` (drops the leading brand word: "Xiaomi Redmi 9A" = "Redmi 9A") and
row names with `dedupeKey("", model)`. `/library/brands` reports `docs`, `rowOnly` and
`models = docs + rowOnly`, and `models` always equals `/models?brand=` `total` — the test
"counts every brand exactly like its model list" walks all brands to keep it that way.
Brand docs are matched with `REPLACE(UPPER(brand),'_','')` so `one_plus` finds `ONEPLUS`.

UI: the brand grid states **model** counts (docs + row-only phones), not part-row counts. A
parent's count includes its sub-brand models, and the sub-brand chip inside a card opens the
sub-brand itself (Tecno 124, Redmi 216, Poco 79). Inside a brand: type tabs from
`model-types`, then the model list, then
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
- Search answers read sideways: `.cards.side` turns `#cd-list` into a horizontal strip
  (one card per part, `flex:0 0 min(80%,380px)`). Both `renderCompatSearchRows` and the
  rows-mode renderer add the class and reset `scrollLeft = 0`, which in RTL is the start
  edge; browsing without a query keeps the vertical grid.
- The theme is light only (`--bg:#F4F6FB`, `--surface:#FFF`). Any new rule that needs a
  panel colour takes `var(--surface)`/`var(--shadow)`; hardcoding a dark `rgba()` brings the
  old look back in one spot.
- Brand logos live in `apps/web/assets/brands/` as `.jpg` except `lenovo`/`lg` (`.svg`);
  `LOGO_EXT` picks the extension and `NO_IMG` lists brands with no file (the letter
  monogram), otherwise every render fires two 404s.
- Do not dedupe the catalog in search or on import: identical-looking rows are different
  parts. `src/lib/compat-search.ts` only scores and sorts now.
- Scraped noise must be stripped on import: 11+ char mixed-case video ids, and
  `(bn56)`/`model:bn56` aliases that only repeat the part code.
- The 1.1 MB model migration cannot be injected as a vitest binding (workerd crashes with a
  hash-index error); tests create `compat_model_docs` and insert two fixtures instead.

- Search runs on the phone. `/v1/catalog/compat/snapshot` carries rows, model docs and
  `brand_rows` (~1.4 MB, once per version); `compatSearchLocal()` in `apps/web/index.html`
  mirrors `search-rows` (rank, dedupe, brand scoping via `buildOwnedIndex`). Both sides must
  change together: compare them with a query matrix before shipping a matcher edit.
- Diagrams are mostly **PDFs**: the base layer renders the page at fit size once, and
  `paintCropPdf()` renders only the visible window at `fit * scale * dpr` with a translate,
  so zoom stays 1:1 and light. Never re-render the whole page at zoom scale.
- Trace isolation reads a pixel the technician taps (`pickTrace`) and washes the rest of the
  board white where the colour does not match; the coloured nets already drawn in the file
  are the master paths. Do not draw invented pins or paths on top of a schematic.

- Sharpness at any zoom is two layers fed by **one** decoded bitmap: `#viewer-canvas` shows
  the fitted page from that bitmap, and `paintCrop()` cuts the visible window out of it into
  `#viewer-crop` at the screen's own pixel size. The crop is a plain `drawImage`, so it is
  repainted on the next rAF (once per frame, right through a pinch) — not after the finger
  lifts. Only the PDF path waits for the gesture to settle, because it has to re-render.
- The diagrams themselves are **PDFs**, so most of this is the pdf.js path: the base page
  is rendered once (`paintPdfPage`, capped at 6M px — at 3× dpr on a tall phone it was a
  60 MB canvas), and the zoom window is rendered by `paintCropPdf` into a **fresh canvas per
  job**. Reusing one canvas made pdf.js refuse the render while another was running, which
  is why zoom used to stay soft and sometimes never sharpen at all. The first move starts a
  render immediately; a second one lands after the gesture settles.
- `prefetchCropPdf()` renders the ~2× centre view in idle time after a page opens, and
  `usePrefetched()` paints it if the zoom matches, so the first pinch is sharp with no wait.
  A parsed document stays in `pdfCache`, so reopening a diagram skips the 5 MB download.
- Decoding is the slow half of opening a diagram, so it happens once: `sharpBitmap()` keeps
  the widest bitmap a phone can show (`sharpCap()`, 4096 px, 2600 on a low-RAM device) and
  both layers read it. The old code decoded twice (a preview, then the original 300 ms
  later), which is exactly the blur-then-sharp the technicians reported.

- What "flicker at open" came from, in order: the header grew a line when the file size
  label arrived (page shoved down), a large PNG was painted while still decoding
  (`img.decode()` now gates the reveal), the first frame was drawn before its transform was
  written, and `will-change` was toggled on/off per gesture (layer rebuild). Keep the bar a
  fixed height, keep the layer permanent, and keep the pixel-exact `measure()` cache so no
  gesture forces a reflow.

- The viewer never paints an unplaced frame: `layoutStage(keepZoom, el)` measures, writes
  the transform synchronously (`paintNow`) and only then may the caller unhide the element.
  The stage is hidden while a file loads, so switching diagrams does not flash.
- `#viewer-marks` (an SVG inside the stage) holds technician pins and the path between
  them, saved per item id in `fp_marks`. Long press places a pin (desktop: double click or
  right click), `◎` isolates the selected pin with a mask, `✕` clears. It cannot name a
  chip on its own: that needs a per-board component table or a vision model.

- Zoomed pages pan with no wall: `clampView()` only centres at fit size, and
  `rescueView()` slides a page back after it is dragged fully off the screen. Do not
  re-introduce edge clamping; it is what made a tall diagram feel stuck.
- Diagrams are 4–15 MB files. `showRaster()` reads the width/height out of the PNG/JPEG
  header and decodes once through `createImageBitmap(..., {resizeWidth, resizeHeight})`
  capped by `sharpCap()`; only a browser without `createImageBitmap` falls back to `<img>`.
  The last two bitmaps stay in `sharpCache`, so reopening a diagram is a cache hit: no
  download and no decode at all.

- The diagram viewer is a transform, not a scroll box: `#viewer-stage` holds the image or
  the PDF canvas at fit size and `paintView()` writes `translate3d(...) scale(...)` from
  `view` (touch pinch/pan, double-tap, wheel, glide). One rAF per frame; clamping keeps a
  zoomed page inside `#canvas`. A PDF page is re-rendered only when the gesture ends
  (`sharpenSoon`), at the pixel size the screen actually shows; an image is cropped every
  frame instead.
- While the viewer is open `keepAwake(true)` holds the screen: `navigator.wakeLock` on the
  web, and the APK's `FixPhone.keepAwake` bridge (`webView.setKeepScreenOn`) as fallback.

- The catalogue lists are cached twice so a tap never waits on a round trip:
  `apiFresh()` in the web app keeps the last answer in memory and `localStorage`
  (`fp_api:<path>`, 10 min) and paints it before refetching, and the worker keeps a
  30 s per-isolate memo for `/catalog/sections`, `/library/devices`, `/library/items`.
  `requireAuth` memoises the session for 8 s and `meterCatalog` its bucket read for 15 s;
  both are the D1 round trips that used to sit in front of every screen.
- The assistant button is the only gold-on-violet element in the app (bottom-left, `.ai-fab`);
  keep it that way so it reads as the assistant and not as another orange control.
- The server, not the phone, decides whether the local copy survives: `revokeLocalCopy()`
  wipes `fp_compat`/`fp_build` on 401/403, `app_closed`, `banned`, `device_mismatch`,
  `no_subscription`, logout, a token that differs from the stored `tok` hash, and an
  `/v1/account/status` answer of `expired` on open or resume.

## Original app map (read-only reference)
`https://story-api.hmzzhproxy29127.workers.dev` serves the app from D1 `story-db`:
`story_compat` (same 1,255 rows, re-imported here) and `story_schem_index` (16,626 files).
The app ranks rows client-side with a module-level cache per `brand|type`; `bulk=1`
prefetches SCREEN, then BATTERY, then GLASS in the background.

## Assistant (مساعد تيكو)
- `apps/api/src/routes/assistant.ts` is a router first: `readQuestion()` turns the Arabic or
  English text into `{intent, bucket, tokens}`; the model is asked only when the intent is
  unclear or the catalogue has nothing.
- Part words are matched after stripping the Arabic article (`lookup()`), so «الشاشة» and
  «شاشة» are the same part. Compat requests without a part answer with `choices` (part
  chips) instead of dumping every table.
- Compat data lives one row per variant (`Infinix Smart 7` / `(X6515)` / `HD (X6516)`), so
  `docsFor()` returns the whole family and `compatAnswer()` merges their parts; each block
  carries `variant` when the row is not the base name.
- Numbers arrive as words far more often than digits («ايفون سفن»), so `MODEL_WORDS` maps
  Arabic number words to digits and «عطل/أعطال» counts as a diagram request.
- `wordIn()` matches tokens on word boundaries, so «6» never matches inside «X6516».
  `deviceGroups()` returns every matching device with a distinct-title count, which lets one
  answer show «IPHONE 7 PLUS INTEL / QCM» side by side instead of guessing.
- Diagram answers never list every file: they return `options` — up to 14 short labels derived
  from the folder's own file names («الشاشة أ», «الشحن والبيانات») that open the file on tap —
  plus one `group` card for the full, searchable list. Exact device matches win; other variants
  come back as `versions` chips that re-ask for that device.
- A model that is missing from a library still gets an honest answer: nearest names, the count
  of its diagrams if any, and never an invented repair checklist.
- Latin names are always rendered inside `dir="ltr";unicode-bidi:isolate` spans; mixing them
  into Arabic lines scrambles the bidi order.
- **A brand is a shelf, not a device name.** Samsung files are named `SM-…`, `A31 ( SM-A315 )`,
  so `lower(device) LIKE '%samsung%'` finds almost nothing and used to answer «لا توجد».
  `sectionIdFor()` resolves a brand word to `sections` (recursive CTE over `parent_id`) and
  `sectionDevices()` lists that shelf: 340 devices for samsung, 83 for honor, 71 for apple.
  The name path still runs for a model token (`brandOnly()` is empty once the question says more
  than the brand).
- **The count is honest and the list is whole.** `filesAnswer()` returns `total` next to
  `versions`; `DEVICE_LIST_CAP` (400) only guards the payload, and the phone filters the rows as
  the user types (`data-ai-vq` + `filterVersions()`). Never write «المعروض أول N» in prose.
- **A device name on its own is a question, not a request.** `readQuestion()` sets `bare` when
  the text has no part, no «مخطط» and no «توافق»; the route then answers «تحب أشوف لك مخططات
  الصيانة ولا توافقات القطع؟» with two `suggestions` chips instead of opening a folder unasked.
- Filler words («أجهزة», «جهازي», «هواتف») live in `STOP`, otherwise they become search tokens
  and every brand question degrades into a name search.

## Assistant brain: open-weights model + tool calling

- The chat model is `@cf/deepseek-ai/deepseek-v4.1-flash-1214` (MIT, open weights), with
  `gpt-oss-120b` → `llama-4-scout` → `llama-3.3-70b` as fallbacks in `MODEL_CHAIN`.
  `AI_MODEL` pins a single model without a redeploy of the chain.
- The model is not asked to remember the catalogue. It is given three tools
  (`find_diagrams`, `find_compat`, `list_devices`); every device, file name and compat row
  in a reply must come from a tool result. Dialect-heavy questions ("مش بياخد شحن خالص")
  reach the same D1 queries the rule parser uses.
- The rule parser still runs first: it is free and instant for clear questions. The agent
  runs only when the rules find nothing, then its structured payload (options, versions,
  group, compat) is returned next to the model's text so the UI keeps its chips.
- Deprecated/blocked on this account: `qwen3-30b`, `gemma-3`, `kimi-k2`, `apertus`.
  Reasoning-only ids (`qwen3.8-27b`, `glm-5.3`, `gemma-4-26b`) return empty `content`
  unless the token budget is large, so they are not in the chain.

## Auth must be built per request

`getAuth(env)` returns a fresh Better Auth instance on every call. Kysely's D1 dialect
acquires a connection through a promise-based mutex; a module-level instance shares that
mutex across requests, and Workers drops a promise created by an already-ended request
("handle_cross_request_promise_resolution"), which surfaces as `Failed to get session`
and a 500 on whatever route was running. Do not memoise the instance.

## Device variants must be real and de-duplicated
- `mergeVariants` folds device names by upper-case: the library stores `IPHONE 11` and `iPhone 11` as separate rows, which used to show one board as two choices.
- The chooser carries `{ device, files }` so the buttons prove the names and counts come from D1, not from the model.
- A family name always asks: "ايفون 12" sits next to PRO, PRO MAX and MINI, and only the user knows which board is on the bench.
- A tapped version card sends `pin`, and the server then skips the chooser: without it, picking `IPHONE 12` would re-open the same question because `IPHONE 12 PRO` extends the name.
- The chooser puts the exact match first, then the biggest folder; the counts are file counts from D1.
- The part filter never hides a second board; the variant question comes before the file list.
- `planFromArgs` translates Arabic model words (ايفون/سفن/بلس) before querying, so tool calls with Arabic names still hit the catalogue.

## One compat source for the screen and the chat
- The compat screen reads `parts` / `compatibilities` / `device_models`; the chat used to read `compat_model_docs`, so "Smart 7" existed in one and not the other. `compatRows()` in `assistant.ts` now queries the same tables first and returns `compatRows` (part + fitting models + match percent), falling back to the docs only when the parts library has nothing.
- A part can belong to several matched names ("Smart 7" and "Smart 7 HD"): the row is labelled with the closest name, and that model's chip is the highlighted one.
- When the requested part is missing for the model, the chat shows the model's other rows and says the part is not recorded, instead of a bare "not found".
- Matching is strict: every typed word must appear in the model name. A word the library never spells ("اتش" in "سمارت 7 اتش دي") is dropped, but if only a bare number survives ("ايفون 13" → "13") no rows are shown, because A13 / Moto G13 read as wrong answers.
- The screen's own search shows both stored libraries: the screen's `compat_rows` (which carry the big universal rows — one screen for 24 phones — that the `parts` table does not have) and `parts`/`compatibilities`. One card per distinct phone list; lists that overlap 80% or more are the same shelf (22 vs 24 phones) and merge into the larger one, so a part stored nine times reads as one row. `compat_model_docs` only answers when neither library has a hit — mixing it in was what made every row look doubled.
- The parts-only switch that came before this was wrong: it hid the universal rows, so "سمارت 7" lost its 24-phone screen and "سمارت 6" lost its screens entirely. Ties prefer the model that equals the query exactly, then the shorter name, so "Smart 7" puts Smart 7 above Smart 7+.
- `latinQuery` maps Arabic words (سمارت/بلس/انفينكس) to their Latin spelling before matching, and "+" is read as the word "plus", so "سمارت 7 بلس" finds "INFINIX SMART 7+".
- The chat (`compatRows()` in `assistant.ts`) reads the same two libraries, matches the screen kind family (LCD/SCREEN/GLASS/TOUCH/INCASSABLE are one family), and skips a `compat_rows` row whose phone list is already shown.
- An empty search state names the part it could not find and lists the model's other stored parts (no LCD for Smart 6 → battery, IC, flex, cover); when nothing matches at all it offers the closest model names in that brand as buttons instead of a fixed "try smart 7" hint.
- Snapshots cached before `parts` existed fetch `/v1/catalog/compat/parts` once and keep it in `fp_parts`; that request is not counted against the daily snapshot quota.

## The assistant must not hand out the library
- Every file is metered when it is opened (distinct items/day, section coverage, bytes/day, concurrent streams), so a prose list would bypass the meter. `BULK_REQUEST` in `assistant.ts` refuses "كل الملفات / كل الموديلات / list all / dump" before the model is called, and the prompt repeats the rule.
- The agent prompt forbids printing item ids, storage paths or download links: a diagram is opened from the chips only.
- **Names are metered by size.** A brand answer hands out hundreds of device names, so `chargeNames()` adds `ceil(names/10)` units (0 under 40 names) on top of the 3-unit turn; the shelf query itself is capped by `DEVICE_LIST_CAP`.
- The viewer prints the account phone and the device tail across every diagram, and the screen blocks context menu and drag. This is deterrence, not protection: the bytes are already on the client.
- Media stays `cache-control: no-store` with auth on every request, so no shared cache can serve one subscriber's file to another.

## Security model (audited 2026-12-26)
- **Client is not a trust boundary.** Every decision lives in the Worker: `requireAuth` (session + device id + fingerprint), `libraryGate` (subscription `period_end`), `resolveEntitlement` (plan sections + per-item grants), `reserveQuota` (Durable Object).
- **Metadata needs a filter.** `/v1/library/items` refuses an empty filter (`filter_required`) and every list is scoped to the account's `plan_sections` (`lib/plan-scope.ts`); the memo key carries the scope so a cached list never crosses plans.
- **Budget is charged by weight.** A 200-row page costs `ceil(rows/20)` units and an assistant turn costs 4, on top of the one-unit middleware tick: 300/h now buys ~26 pages, not 300.
- **Snapshot is watermarked** (`trace: fp-xxxxxxxx`) so a leaked compat export maps back to the account that pulled it.
- **Device sharing is signalled, not assumed.** A different `x-device-fp` on the same `device_id` is logged (`access_events.reason='fp_mismatch'`); the third in 24 h raises a `device_share` alert.
- Measured: bulk media pull stops at the byte quota (~31 MB on trial), traversal/encoding/SQL tricks all 404/400, model prompt cannot reach R2 or D1 beyond three read-only tools, model output is escaped before rendering.

## Play publishing

`tools/playctl.py` covers listing text, images, contact details, bundles and
tracks. `tools/play_datasafety.py` pushes `tools/data-safety.csv`, which is the
same CSV the console imports — the Data safety form is the one app-content page
Google exposes over the API (`applications.dataSafety`). Everything else in
App content (privacy policy, app access, ads, content rating, target audience,
government/financial/health, category, price, e-mail testers) exists only in the
console UI, so it cannot be automated with a service account.

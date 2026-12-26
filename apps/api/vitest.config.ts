import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

const sql = (file: string) => readFileSync(resolve(__dirname, file), "utf8");

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        isolatedStorage: false,
        // Remote bindings need a wrangler login, which CI never has; every
        // binding here is simulated or replaced by a local binding.
        remoteBindings: false,
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            ENVIRONMENT: "test",
            BETTER_AUTH_SECRET: "test-secret-value-for-workers-pool-32b",
            BETTER_AUTH_URL: "http://example.com",
            INTERNAL_TOKEN: "test-internal-token",
            CONTENT_KEK: "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=",
            SQL_INIT: sql("migrations/0001_init.sql"),
            SQL_CATALOG: sql("migrations/0002_catalog.sql"),
            SQL_AUTH: sql("migrations/0003_better_auth.sql"),
            SQL_STORAGE: sql("migrations/0004_legacy_storage.sql"),
            SQL_BRANDS: sql("migrations/0005_brand_normalisation.sql"),
            SQL_COMPAT_LIBRARY: sql("migrations/0006_compat_library.sql"),
            SQL_COMPAT_EDITS: sql("migrations/0009_compat_owner_edits.sql"),
            SQL_COMPAT_SUBS: sql("migrations/0010_compat_sub_brands.sql"),
            SQL_COMPAT_JUNK: sql("migrations/0012_compat_strip_bracket_junk.sql"),
            SQL_COMPAT_EXTRA_BRANDS: sql("migrations/0014_compat_extra_brands.sql"),
            SQL_DEVICE_BINDING: sql("migrations/0015_device_binding.sql"),
            SQL_APP_CONFIG: sql("migrations/0016_app_config.sql"),
            SQL_SIGNUP_GUARDS: sql("migrations/0017_signup_guards.sql"),
            SQL_SAME_PHONE: sql("migrations/0018_same_phone_guard.sql"),
            SQL_REQUEST_BUCKETS: sql("migrations/0019_request_buckets.sql"),
            SQL_USER_COUNTRY: sql("migrations/0020_user_country.sql"),
          },
        },
      },
    },
  },
});

import { app } from "./app";
import { purgeDeletedAccounts } from "./lib/purge";
import type { Env } from "./env";

export { QuotaObject } from "./durable/quota-object";

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(purgeDeletedAccounts(env.DB));
  },
} satisfies ExportedHandler<Env>;

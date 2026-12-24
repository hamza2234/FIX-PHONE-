import { app } from "./app";
import type { Env } from "./env";

export { QuotaObject } from "./durable/quota-object";

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;

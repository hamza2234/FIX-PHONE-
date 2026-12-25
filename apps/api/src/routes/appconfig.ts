import { Hono } from "hono";
import type { AppEnv } from "../env";
import { configValue, lockMode, trialDays } from "../lib/access";

export const appConfigRoutes = new Hono<AppEnv>();

// Read before sign-in: an outdated build must be told to update, the sign-up
// screen must state the trial it is giving away, and the app must know whether
// it is open at all.
appConfigRoutes.get("/config", async (c) => {
  const [minVersion, storeUrl, mode, days, support] = await Promise.all([
    configValue(c.env.DB, "min_app_version", ""),
    configValue(c.env.DB, "store_url", ""),
    lockMode(c.env.DB),
    trialDays(c.env.DB),
    configValue(c.env.DB, "support_phone", ""),
  ]);
  return c.json({
    min_version: minVersion,
    store_url: storeUrl,
    lock_mode: mode,
    trial_days: days,
    support_phone: support,
    server_time: Date.now(),
  });
});

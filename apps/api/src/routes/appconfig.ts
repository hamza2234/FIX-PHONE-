import { Hono } from "hono";
import type { AppEnv } from "../env";
import { configValue, lockMode } from "../lib/access";

export const appConfigRoutes = new Hono<AppEnv>();

// Read before sign-in: an outdated build must be told to update, and the app
// must know whether it is open at all.
appConfigRoutes.get("/config", async (c) => {
  const [minVersion, storeUrl, mode] = await Promise.all([
    configValue(c.env.DB, "min_app_version", ""),
    configValue(c.env.DB, "store_url", ""),
    lockMode(c.env.DB),
  ]);
  return c.json({ min_version: minVersion, store_url: storeUrl, lock_mode: mode, server_time: Date.now() });
});

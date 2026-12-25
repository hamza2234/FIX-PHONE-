import { Hono } from "hono";
import type { AppEnv, Env } from "../env";
import { configValue, lockMode, trialDays } from "../lib/access";

export const appConfigRoutes = new Hono<AppEnv>();

/**
 * Names what is deployed right now. The app compares it with the build it
 * booted with and reloads itself, which is how a fix reaches a phone that left
 * the app open.
 */
async function deployedBuild(env: Env, url: string): Promise<string> {
  // The deployment id is exact and free; the ETag below only covers local runs
  // and any deploy that predates the binding.
  const deployment = env.CF_VERSION_METADATA?.id;
  if (deployment) return deployment;
  if (!env.ASSETS) return "dev";
  try {
    const res = await env.ASSETS.fetch(new Request(new URL("/index.html", url).toString(), { method: "HEAD" }));
    return res.headers.get("etag") || res.headers.get("last-modified") || "dev";
  } catch {
    return "dev";
  }
}

appConfigRoutes.get("/build", async (c) => c.json({ build: await deployedBuild(c.env, c.req.url) }));

// Read before sign-in: an outdated build must be told to update, the sign-up
// screen must state the trial it is giving away, and the app must know whether
// it is open at all.
appConfigRoutes.get("/config", async (c) => {
  const [minVersion, storeUrl, mode, days, support, build] = await Promise.all([
    configValue(c.env.DB, "min_app_version", ""),
    configValue(c.env.DB, "store_url", ""),
    lockMode(c.env.DB),
    trialDays(c.env.DB),
    configValue(c.env.DB, "support_phone", ""),
    deployedBuild(c.env, c.req.url),
  ]);
  return c.json({
    min_version: minVersion,
    store_url: storeUrl,
    lock_mode: mode,
    trial_days: days,
    support_phone: support,
    build,
    server_time: Date.now(),
  });
});

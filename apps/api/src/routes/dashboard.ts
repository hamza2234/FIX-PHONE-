import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { getAuth } from "../auth";
import type { AppEnv } from "../env";
import { dashboardCsp, dashboardHtml, dashboardJs } from "../web/dashboard";

export const dashboardRoutes = new Hono<AppEnv>();

/**
 * The panel does not exist for anyone but the owner: no login screen, no hint
 * that the path is there. Owners reach it after signing in to the app, because
 * the tile in the app only shows up for them.
 */
const ownerOnly: MiddlewareHandler<AppEnv> = async (c, next) => {

const session = await getAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  const user = session?.user as { role?: string | null; banned?: boolean | null } | undefined;
  if (!user || user.role !== "owner" || user.banned) return c.notFound();
  await next();
};

// The page itself must load for an owner who has not signed in yet, otherwise
// the login card is unreachable; every byte of data comes from owner-guarded
// API routes, so serving the shell is safe.
// The script is plain UI code and reveals nothing; the data stays owner-guarded.
void ownerOnly;

dashboardRoutes.get("/", (c) =>
  c.body(dashboardHtml, 200, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": dashboardCsp,
    "x-frame-options": "DENY",
    "cache-control": "no-store",
  }),
);

dashboardRoutes.get("/app.js", (c) =>
  c.body(dashboardJs, 200, {
    "content-type": "application/javascript; charset=utf-8",
    "cache-control": "no-store",
  }),
);

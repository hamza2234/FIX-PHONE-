import { Hono } from "hono";
import type { AppEnv } from "../env";
import { dashboardCsp, dashboardHtml, dashboardJs } from "../web/dashboard";

export const dashboardRoutes = new Hono<AppEnv>();

// The panel does not exist for anyone but the owner. Its shell is served to
// anyone on purpose: an owner who has not signed in yet needs the login card,
// and every byte of data comes from owner-guarded API routes. The script is
// plain UI code and reveals nothing.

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

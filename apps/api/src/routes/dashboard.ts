import { Hono } from "hono";
import type { AppEnv } from "../env";
import { dashboardCsp, dashboardHtml, dashboardJs } from "../web/dashboard";

export const dashboardRoutes = new Hono<AppEnv>();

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

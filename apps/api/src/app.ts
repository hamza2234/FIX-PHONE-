import { Hono } from "hono";
import type { AppEnv } from "./env";
import type { QuotaPolicy, QuotaRequest } from "./lib/quota";
import { timingSafeEqualString } from "./lib/timing-safe";
import { adminRoutes } from "./routes/admin";
import { authRoutes } from "./routes/auth";
import { catalogRoutes } from "./routes/catalog";
import { dashboardRoutes } from "./routes/dashboard";
import { mediaRoutes } from "./routes/media";

export const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  await next();
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "no-referrer");
  c.header("cache-control", "no-store");
});

app.get("/health", (c) => c.json({ ok: true, environment: c.env.ENVIRONMENT }));

app.route("/api/auth", authRoutes);
app.route("/v1/admin", adminRoutes);
app.route("/v1", catalogRoutes);
app.route("/v1/media", mediaRoutes);
app.route("/admin", dashboardRoutes);

interface ReservePayload {
  userId: string;
  day: string;
  policy: QuotaPolicy;
  request: QuotaRequest;
}

app.post("/internal/quota/reserve", async (c) => {
  if (!timingSafeEqualString(c.req.header("x-internal-token"), c.env.INTERNAL_TOKEN)) {
    return c.json({ error: "forbidden" }, 403);
  }

  const payload = await c.req.json<ReservePayload>();
  if (!payload?.userId || !payload?.day || !payload?.policy || !payload?.request) {
    return c.json({ error: "invalid_payload" }, 400);
  }

  const stub = c.env.QUOTA.get(c.env.QUOTA.idFromName(payload.userId));
  const response = await stub.fetch("https://quota/reserve", {
    method: "POST",
    body: JSON.stringify({
      op: "reserve",
      day: payload.day,
      policy: payload.policy,
      request: payload.request,
    }),
  });

  return new Response(response.body, {
    status: response.status,
    headers: { "content-type": "application/json" },
  });
});

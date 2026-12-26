import { Hono } from "hono";
import type { AppEnv } from "./env";
import type { QuotaPolicy, QuotaRequest } from "./lib/quota";
import { timingSafeEqualString } from "./lib/timing-safe";
import { getAuth } from "./auth";
import { hasActiveSubscription, lockMode } from "./lib/access";
import { accountLabel, deviceOwner, hashPart, maskEmail, samePhoneOwner } from "./lib/device-binding";
import { adminRoutes } from "./routes/admin";
import { authRoutes } from "./routes/auth";
import { accountRoutes } from "./routes/account";
import { announcementRoutes } from "./routes/announcement";
import { assistantRoutes } from "./routes/assistant";
import { appConfigRoutes } from "./routes/appconfig";
import { catalogRoutes } from "./routes/catalog";
import { dashboardRoutes } from "./routes/dashboard";
import { legalRoutes } from "./routes/legal";
import { mediaRoutes } from "./routes/media";

export const app = new Hono<AppEnv>();

// The Android shell serves its bundled UI from this origin, so its fetches to
// the API are cross-origin. Only that origin is allowed; credentials stay in
// the Authorization header rather than cookies.
const SHELL_ORIGINS = new Set(["https://app.fixphone.local"]);

app.use("*", async (c, next) => {
  const origin = c.req.header("origin");
  if (origin && SHELL_ORIGINS.has(origin)) {
    c.header("access-control-allow-origin", origin);
    c.header("vary", "origin");
    c.header("access-control-allow-headers", "authorization, content-type, x-device-id");
    c.header("access-control-allow-methods", "GET, POST, PATCH, DELETE, OPTIONS");
    c.header("access-control-max-age", "86400");
  }
  if (c.req.method === "OPTIONS") return c.body(null, 204);
  await next();
});

app.use("*", async (c, next) => {
  await next();
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "no-referrer");
  // Routes that cache on purpose (announcement image, compat snapshot) keep
  // their own header; this default only fills the gaps.
  if (!c.res.headers.has("cache-control")) c.header("cache-control", "no-store");
});

app.get("/health", (c) => c.json({ ok: true, environment: c.env.ENVIRONMENT }));

/**
 * One gate in front of the library. "closed" stops everyone but staff, and
 * "subscribers" lets only accounts with live days through, so the owner can
 * switch the whole app on or off from the dashboard.
 */
/** The app asks this before sign-up so the phone can explain the block itself. */
app.get("/v1/device/check", async (c) => {
  const deviceId = (c.req.query("device") ?? c.req.header("x-device-id") ?? "").trim();
  if (!/^[A-Za-z0-9._:-]{8,96}$/.test(deviceId)) return c.json({ claimed: false });
  // A wiped id still belongs to a phone: the same handset behind the same
  // connection is recognised here too, so the block is explained before a
  // password is typed instead of after.
  const fp = (c.req.query("fp") ?? c.req.header("x-device-fp") ?? "").trim();
  const samePhone = deviceId.startsWith("dev-") && /^[0-9a-fA-F]{8,64}$/.test(fp)
    ? await samePhoneOwner(c.env.DB, hashPart(fp), Date.now() - 7 * 86_400_000)
    : null;
  const owner = (await deviceOwner(c.env.DB, deviceId)) ?? samePhone;
  const support = await c.env.DB.prepare("SELECT value FROM app_config WHERE key = 'support_phone'")
    .first<{ value: string }>();
  const banned = owner
    ? await c.env.DB.prepare('SELECT banned FROM "user" WHERE id = ?')
        .bind(owner.id)
        .first<{ banned: number | null }>()
    : null;
  return c.json({
    claimed: !!owner,
    email: owner ? maskEmail(owner.email) : "",
    label: owner ? accountLabel(owner.email) : "",
    blocked: Boolean(banned?.banned),
    support: support?.value ?? "",
  });
});

const libraryGate = async (c: any, next: any) => {
  const session = await getAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return next();
  const role = (session.user as { role?: string | null }).role;
  if (role === "owner" || role === "admin") return next();
  const mode = await lockMode(c.env.DB);
  if (mode === "closed") return c.json({ error: "app_closed" }, 403);
  if (mode === "subscribers" && !(await hasActiveSubscription(c.env.DB, session.user.id))) {
    return c.json({ error: "subscription_required" }, 403);
  }
  return next();
};
app.use("/v1/catalog/*", libraryGate);
app.use("/v1/assistant", libraryGate);

app.use("/v1/media/*", async (c, next) => {
  const session = await getAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return next();
  const role = (session.user as { role?: string | null }).role;
  if (role === "owner" || role === "admin") return next();
  const mode = await lockMode(c.env.DB);
  if (mode === "closed") return c.json({ error: "app_closed" }, 403);
  return next();
});

app.route("/api/auth", authRoutes);
app.route("/v1/admin", adminRoutes);
app.route("/v1/me", accountRoutes);
app.route("/v1/announcement", announcementRoutes);
app.route("/v1/app", appConfigRoutes);
app.route("/v1", assistantRoutes);
app.route("/v1", catalogRoutes);
app.route("/v1/media", mediaRoutes);
app.route("/admin", dashboardRoutes);
app.route("/", legalRoutes);
// One page, two names: the old /dashboard link redirects to the live one.
app.get("/dashboard", (c) => c.redirect("/admin"));
app.get("/dashboard/*", (c) => c.redirect("/admin"));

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

import { Hono } from "hono";
import { getAuth } from "../auth";
import { deviceAllowed } from "../lib/device-limit";
import type { AppEnv } from "../env";

export const authRoutes = new Hono<AppEnv>();

const DEVICE_PATHS = new Set(["/sign-in/email", "/sign-up/email"]);

authRoutes.use("*", async (c, next) => {
  const path = c.req.path.replace(/^\/api\/auth/, "");
  if (c.req.method !== "POST" || !DEVICE_PATHS.has(path)) return next();

  const body = (await c.req.raw
    .clone()
    .json()
    .catch(() => null)) as { email?: string; deviceId?: string } | null;
  const deviceId = (c.req.header("x-device-id") ?? body?.deviceId ?? "").trim();
  if (!deviceId) return c.json({ message: "device_id_required" }, 400);

  const email = (body?.email ?? "").trim().toLowerCase();
  if (path === "/sign-up/email" || !email) return next();

  const account = await c.env.DB.prepare(
    `SELECT u.id AS id, u.role AS role,
            (SELECT p.max_devices FROM subscriptions s JOIN plans p ON p.id = s.plan_id
              WHERE s.user_id = u.id AND s.status = 'active'
                AND (s.period_end IS NULL OR s.period_end > ?)
              ORDER BY s.period_end DESC LIMIT 1) AS plan_devices
       FROM "user" u WHERE lower(u.email) = ?`,
  )
    .bind(Date.now(), email)
    .first<{ id: string; role: string | null; plan_devices: number | null }>();
  if (!account) return next();

  // Staff are exempt: locking the owner out also locks the recovery path.
  if (account.role === "owner" || account.role === "admin") return next();
  const maxDevices = Math.max(1, account.plan_devices ?? 1);
  const { results } = await c.env.DB.prepare(
    `SELECT DISTINCT "deviceId" FROM "session"
      WHERE "userId" = ? AND "deviceId" IS NOT NULL AND "expiresAt" > ?`,
  )
    .bind(account.id, new Date().toISOString())
    .all<{ deviceId: string }>();
  const bound = (results ?? []).map((row) => row.deviceId);
  if (!deviceAllowed(maxDevices, bound, deviceId)) {
    return c.json({ message: "device_already_bound" }, 403);
  }
  return next();
});

// better-auth serves the whole auth surface (sign-up, sign-in, get-session,
// sign-out, admin ban/unban, JWT) and owns its own tables.
authRoutes.on(["GET", "POST"], "/*", (c) => getAuth(c.env).handler(c.req.raw));

import type { MiddlewareHandler } from "hono";
import { getAuth } from "../auth";
import type { AppEnv } from "../env";

const STAFF = new Set(["owner", "admin"]);

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await getAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "unauthorized" }, 401);

  const user = session.user as typeof session.user & { role?: string | null; banned?: boolean | null };
  if (user.banned) return c.json({ error: "account_disabled" }, 403);

  const role = user.role ?? "user";
  // A session belongs to the phone that created it. Replaying the token from
  // another device would otherwise skip the one-phone rule and every quota that
  // hangs off it. Staff keep working from the dashboard and curl.
  const sessionDevice = (session.session as { deviceId?: string | null }).deviceId ?? "";
  if (sessionDevice && !STAFF.has(role)) {
    const sent = c.req.header("x-device-id")?.trim() ?? "";
    if (sent !== sessionDevice) return c.json({ error: "device_mismatch" }, 403);
  }

  c.set("user", { id: user.id, email: user.email, role });
  c.set("sid", session.session.id);
  await next();
};

export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("user").role !== "owner") {
    return c.json({ error: "forbidden" }, 403);
  }
  await next();
};

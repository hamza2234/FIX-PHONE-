import type { MiddlewareHandler } from "hono";
import { getAuth } from "../auth";
import type { AppEnv } from "../env";

const STAFF = new Set(["owner", "admin"]);
// One screen is several reads in a row, and each one paid a D1 session lookup.
// A few seconds of memo per isolate removes that from the tap; a revoked or
// logged-out session still stops working within that window.
const SESSION_MS = 8_000;
const known = new Map<
  string,
  { at: number; user: { id: string; email: string; role: string }; sid: string }
>();

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = (c.req.raw.headers.get("authorization") ?? "") + "|" + (c.req.header("x-device-id") ?? "");
  const hit = known.get(key);
  if (hit && Date.now() - hit.at < SESSION_MS) {
    c.set("user", hit.user);
    c.set("sid", hit.sid);
    return next();
  }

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
  if (known.size > 500) known.clear();
  known.set(key, {
    at: Date.now(),
    user: { id: user.id, email: user.email, role },
    sid: session.session.id,
  });
  await next();
};

export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("user").role !== "owner") {
    return c.json({ error: "forbidden" }, 403);
  }
  await next();
};

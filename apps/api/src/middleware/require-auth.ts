import type { MiddlewareHandler } from "hono";
import { getAuth } from "../auth";
import { hashPart } from "../lib/device-binding";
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

  // A copied session keeps the same device id but cannot fake the handset: a
  // different fingerprint is recorded, and three of them raise an alert. Only
  // once per memo miss so the check costs one row read at most every 8 s.
  const sentFp = (c.req.header("x-device-fp") ?? "").trim().toLowerCase();
  if (/^[0-9a-f]{16}$/.test(sentFp) && sessionDevice && !STAFF.has(role)) {
    const bound = await c.env.DB.prepare(
      "SELECT fp_hash FROM device_bindings WHERE device_id = ? AND user_id = ?",
    )
      .bind(sessionDevice, user.id)
      .first<{ fp_hash: string | null }>();
    if (bound?.fp_hash && bound.fp_hash !== hashPart(sentFp)) {
      c.executionCtx.waitUntil(noteFpMismatch(c.env, user.id, c.req.header("cf-connecting-ip") ?? null));
    }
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

/**
 * One phone holds one account. A second handset replaying the same token sends a
 * different fingerprint; the account is not cut off on the spot (networks and
 * browsers change), but the owner sees it and can decide.
 */
async function noteFpMismatch(env: AppEnv["Bindings"], userId: string, ip: string | null): Promise<void> {
  const since = Date.now() - 86_400_000;
  try {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM access_events WHERE user_id = ? AND reason = 'fp_mismatch' AND ts > ?",
    )
      .bind(userId, since)
      .first<{ n: number }>();
    const seen = (row?.n ?? 0) + 1;
    await env.DB.prepare(
      "INSERT INTO access_events (user_id, item_id, action, reason, bytes, sid, ip, ts) VALUES (?, '', 'view', 'fp_mismatch', 0, '', ?, ?)",
    )
      .bind(userId, ip, Date.now())
      .run();
    if (seen === 3) {
      await env.DB.prepare(
        "INSERT INTO security_alerts (user_id, rule, severity, evidence, status, ts) VALUES (?, 'device_share', 'high', ?, 'open', ?)",
      )
        .bind(userId, `3 fingerprint mismatches in 24h, last ip ${ip ?? "unknown"}`, Date.now())
        .run();
    }
  } catch {
    // Telemetry must never fail the request it observes.
  }
}

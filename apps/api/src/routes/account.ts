import { Hono } from "hono";
import { requireAuth } from "../middleware/require-auth";
import type { AppEnv } from "../env";

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.use("*", requireAuth);

const DAY = 24 * 60 * 60 * 1000;

/**
 * What the user is entitled to right now, for the account sheet in the app.
 * Only the caller's own data is read; nothing here lists other accounts.
 */
accountRoutes.get("/status", async (c) => {
  const user = c.get("user");
  const now = Date.now();

  const [subscription, devices, session, account] = await Promise.all([
    c.env.DB.prepare(
      `SELECT p.id AS plan_id, p.name AS plan_name, p.max_devices,
              s.status, s.period_end, s.created_at
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
        WHERE s.user_id = ?
        ORDER BY CASE WHEN s.status = 'active' THEN 0 ELSE 1 END, s.period_end DESC
        LIMIT 1`,
    )
      .bind(user.id)
      .first<{
        plan_id: string;
        plan_name: string;
        max_devices: number;
        status: string;
        period_end: number | null;
        created_at: number;
      }>(),
    c.env.DB.prepare(
      `SELECT COUNT(DISTINCT "deviceId") AS used FROM "session"
        WHERE "userId" = ? AND "deviceId" IS NOT NULL AND "expiresAt" > ?`,
    )
      .bind(user.id, new Date(now).toISOString())
      .first<{ used: number }>(),
    c.env.DB.prepare('SELECT "deviceId", "expiresAt", "createdAt" FROM "session" WHERE id = ?')
      .bind(c.get("sid"))
      .first<{ deviceId: string | null; expiresAt: string; createdAt: string }>(),
    // Read here rather than from the session: the auth library only returns the
    // columns it knows about, and the country arrived after it was set up.
    c.env.DB.prepare('SELECT country FROM "user" WHERE id = ?')
      .bind(user.id)
      .first<{ country: string | null }>(),
  ]);

  const live =
    subscription?.status === "active" &&
    (subscription.period_end === null || subscription.period_end > now);

  let state: "owner" | "paid" | "trial" | "free" | "expired";
  if (user.role === "owner") state = "owner";
  else if (live) {
    const plan = subscription?.plan_id;
    state = plan === "free" ? "free" : plan === "trial" ? "trial" : "paid";
  }
  else if (subscription?.period_end && subscription.period_end <= now) state = "expired";
  else state = "free";

  const periodEnd = subscription?.period_end ?? null;
  // Null means "no end date", which is a lifetime plan, not a missing account.
  // An account with no subscription has zero days, so the app never shows it as
  // unlimited just because the row is absent.
  const unlimited = user.role === "owner" || (!!subscription && live && periodEnd === null);
  const daysLeft = unlimited ? null : periodEnd ? Math.max(0, Math.ceil((periodEnd - now) / DAY)) : 0;

  // An account without a subscription still sits on the free plan, so the sheet
  // never shows a blank plan for a working account.
  const free = subscription
    ? null
    : await c.env.DB.prepare("SELECT id, name, max_devices FROM plans WHERE id = 'free'").first<{
        id: string;
        name: string;
        max_devices: number;
      }>();

  return c.json({
    email: user.email,
    role: user.role,
    country: account?.country ?? null,
    state,
    plan: subscription
      ? { id: subscription.plan_id, name: subscription.plan_name }
      : free
        ? { id: free.id, name: free.name }
        : null,
    trial: state === "trial",
    period_start: subscription?.created_at ?? null,
    period_end: periodEnd,
    days_left: daysLeft,
    unlimited,
    device_id: session?.deviceId ?? null,
    session_expires: session?.expiresAt ?? null,
    devices_used: devices?.used ?? 0,
    max_devices: subscription?.max_devices ?? free?.max_devices ?? 1,
    server_time: now,
  });
});

const DELETION_GRACE_DAYS = 7;

/**
 * Self-service account deletion, required by Google Play for apps with
 * accounts. The account is parked for a week instead of wiped: the row stays so
 * the phone is still claimed and the account still banned, which stops one
 * handset from minting a fresh account every few minutes. The daily cron in
 * lib/purge.ts performs the final delete once purge_after passes.
 */
accountRoutes.delete("/", async (c) => {
  const user = c.get("user");
  if (user.role === "owner") return c.json({ error: "owner_account" }, 409);

  const db = c.env.DB;
  const now = Date.now();
  const existing = await db
    .prepare("SELECT purge_after FROM account_deletions WHERE user_id = ?")
    .bind(user.id)
    .first<{ purge_after: number }>();
  if (existing) {
    return c.json({ pending: true, purge_after: existing.purge_after, grace_days: DELETION_GRACE_DAYS });
  }

  const purgeAfter = now + DELETION_GRACE_DAYS * DAY;
  const binding = await db
    .prepare("SELECT device_id FROM device_bindings WHERE user_id = ?")
    .bind(user.id)
    .first<{ device_id: string }>();

  await db.batch([
    db
      .prepare(
        `INSERT INTO account_deletions (user_id, email, device_id, requested_at, purge_after)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(user.id, user.email, binding?.device_id ?? null, now, purgeAfter),
    db
      .prepare('UPDATE "user" SET banned = 1, "banReason" = ?, "updatedAt" = ? WHERE id = ?')
      .bind("account_deletion_requested", new Date(now).toISOString(), user.id),
    db.prepare('DELETE FROM "session" WHERE "userId" = ?').bind(user.id),
  ]);

  return c.json({ pending: true, purge_after: purgeAfter, grace_days: DELETION_GRACE_DAYS });
});

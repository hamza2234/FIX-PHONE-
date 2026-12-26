import type { D1Database } from "@cloudflare/workers-types";

export type LockMode = "off" | "subscribers" | "closed";

const DAY = 24 * 60 * 60 * 1000;

export async function configValue(db: D1Database, key: string, fallback: string): Promise<string> {
  const row = await db
    .prepare("SELECT value FROM app_config WHERE key = ?")
    .bind(key)
    .first<{ value: string }>();
  return row?.value ?? fallback;
}

export async function setConfig(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare("INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}

export async function lockMode(db: D1Database): Promise<LockMode> {
  const value = await configValue(db, "lock_mode", "off");
  return value === "subscribers" || value === "closed" ? value : "off";
}

/** Accounts the store reviewers sign in with. The one-device rule would block
 *  them, because they test on a handset we never saw. Override with the
 *  app_config key `review_emails` (comma separated) when the demo changes. */
const DEFAULT_REVIEW_EMAILS = ["9677701234567@phone.local", "9677701234568@phone.local", "review@fixphone.app"];

export async function isReviewAccount(db: D1Database, email: string): Promise<boolean> {
  const configured = await configValue(db, "review_emails", "");
  const list = (configured || DEFAULT_REVIEW_EMAILS.join(","))
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

export async function trialDays(db: D1Database): Promise<number> {
  return Math.max(0, Math.min(3650, Number(await configValue(db, "trial_days", "3")) || 0));
}

export async function hasActiveSubscription(
  db: D1Database,
  userId: string,
  now = Date.now(),
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM subscriptions
        WHERE user_id = ? AND status = 'active' AND (period_end IS NULL OR period_end > ?) LIMIT 1`,
    )
    .bind(userId, now)
    .first<{ ok: number }>();
  return Boolean(row);
}

/**
 * Gives the user `days` of access. An existing period is extended, so a gift on
 * top of a paid month adds to the end instead of replacing it.
 */
export async function grantDays(db: D1Database, userId: string, days: number): Promise<void> {
  const now = Date.now();
  const extra = Math.max(1, Math.round(days)) * DAY;
  const active = await db
    .prepare(
      `SELECT id, period_end FROM subscriptions
        WHERE user_id = ? AND status = 'active' AND (period_end IS NULL OR period_end > ?)
        ORDER BY period_end DESC LIMIT 1`,
    )
    .bind(userId, now)
    .first<{ id: string; period_end: number | null }>();

  if (active) {
    await db
      .prepare("UPDATE subscriptions SET period_end = ?, updated_at = ? WHERE id = ?")
      .bind((active.period_end ?? now) + extra, now, active.id)
      .run();
    return;
  }

  await db.prepare("INSERT OR IGNORE INTO plans (id, name, max_devices, quota_policy_id, is_active, created_at) VALUES ('trial', 'Trial', 1, 'free', 1, 0)").run();
  // A trial opens the whole library, otherwise the days would be useless.
  await db.prepare("INSERT OR IGNORE INTO plan_sections (plan_id, section_id) SELECT 'trial', id FROM sections").run();
  await db
    .prepare(
      `INSERT INTO subscriptions (id, user_id, plan_id, status, period_end, created_at, updated_at)
       VALUES (?, ?, 'trial', 'active', ?, ?, ?)`,
    )
    .bind(`sub_${crypto.randomUUID()}`, userId, now + extra, now, now)
    .run();
}

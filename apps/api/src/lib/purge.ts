import type { D1Database } from "@cloudflare/workers-types";

const USER_TABLES = [
  "item_grants",
  "access_events",
  "security_alerts",
  "request_buckets",
  "device_bindings",
  "subscriptions",
];

/**
 * Final step of an account deletion: everything keyed by the user id, then the
 * auth rows, then the request itself. Called from the daily cron.
 */
export async function purgeDeletedAccounts(db: D1Database, now = Date.now()): Promise<number> {
  const due = await db
    .prepare("SELECT user_id FROM account_deletions WHERE purge_after <= ? LIMIT 100")
    .bind(now)
    .all<{ user_id: string }>();

  for (const { user_id: id } of due.results ?? []) {
    await db.batch([
      ...USER_TABLES.map((t) => db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(id)),
      db.prepare('DELETE FROM "session" WHERE "userId" = ?').bind(id),
      db.prepare('DELETE FROM "account" WHERE "userId" = ?').bind(id),
      db.prepare("DELETE FROM account_deletions WHERE user_id = ?").bind(id),
      db.prepare('DELETE FROM "user" WHERE id = ?').bind(id),
    ]);
  }
  return (due.results ?? []).length;
}

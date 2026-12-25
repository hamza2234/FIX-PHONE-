import type { D1Database } from "@cloudflare/workers-types";

export async function boundDevice(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT device_id FROM device_bindings WHERE user_id = ?")
    .bind(userId)
    .first<{ device_id: string }>();
  return row?.device_id ?? null;
}

export async function bindDevice(db: D1Database, userId: string, deviceId: string): Promise<void> {
  // A phone holds one account at a time; support must release it first.
  await db
    .prepare(
      `INSERT OR IGNORE INTO device_bindings (user_id, device_id, bound_at)
       SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM device_bindings WHERE device_id = ?)`,
    )
    .bind(userId, deviceId, Date.now(), deviceId)
    .run();
}

export function maskEmail(email: string): string {
  const [name = "", domain = ""] = email.split("@");
  if (!domain) return "***";
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, Math.min(4, name.length - 2)))}@${domain}`;
}

export async function deviceOwner(
  db: D1Database,
  deviceId: string,
): Promise<{ id: string; email: string } | null> {
  return db
    .prepare(
      `SELECT u.id, u.email FROM device_bindings b JOIN "user" u ON u.id = b.user_id WHERE b.device_id = ?`,
    )
    .bind(deviceId)
    .first<{ id: string; email: string }>();
}

export async function releaseDevice(db: D1Database, userId: string): Promise<void> {
  await db.prepare("DELETE FROM device_bindings WHERE user_id = ?").bind(userId).run();
}

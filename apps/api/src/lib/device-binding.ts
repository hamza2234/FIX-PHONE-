import type { D1Database } from "@cloudflare/workers-types";

export async function boundDevice(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT device_id FROM device_bindings WHERE user_id = ?")
    .bind(userId)
    .first<{ device_id: string }>();
  return row?.device_id ?? null;
}

export async function bindDevice(db: D1Database, userId: string, deviceId: string): Promise<void> {
  await db
    .prepare("INSERT OR IGNORE INTO device_bindings (user_id, device_id, bound_at) VALUES (?, ?, ?)")
    .bind(userId, deviceId, Date.now())
    .run();
}

export async function releaseDevice(db: D1Database, userId: string): Promise<void> {
  await db.prepare("DELETE FROM device_bindings WHERE user_id = ?").bind(userId).run();
}

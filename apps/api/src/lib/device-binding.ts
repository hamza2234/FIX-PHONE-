import type { D1Database } from "@cloudflare/workers-types";

export async function boundDevice(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT device_id FROM device_bindings WHERE user_id = ?")
    .bind(userId)
    .first<{ device_id: string }>();
  return row?.device_id ?? null;
}

export async function bindDevice(
  db: D1Database,
  userId: string,
  deviceId: string,
  meta: { fpHash?: string; ipHash?: string } = {},
): Promise<void> {
  // A phone holds one account at a time; support must release it first.
  await db
    .prepare(
      `INSERT OR IGNORE INTO device_bindings (user_id, device_id, bound_at, fp_hash, ip_hash)
       SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM device_bindings WHERE device_id = ?)`,
    )
    .bind(userId, deviceId, Date.now(), meta.fpHash ?? null, meta.ipHash ?? null, deviceId)
    .run();
}

/** The account this handset already has, even when its stored id was wiped.
 *  The handset fingerprint identifies the phone; the network address cannot,
 *  because mobile carriers rotate it constantly and would lock real users out. */
export async function samePhoneOwner(
  db: D1Database,
  fpHash: string,
  since: number,
  userId = "",
): Promise<{ id: string; email: string } | null> {
  if (!fpHash) return null;
  const filter = userId ? " AND b.user_id = ?" : "";
  const params = userId ? [fpHash, since, userId] : [fpHash, since];
  return db
    .prepare(
      `SELECT u.id, u.email FROM device_bindings b JOIN "user" u ON u.id = b.user_id
        WHERE b.fp_hash = ? AND b.bound_at > ?${filter}
        LIMIT 1`,
    )
    .bind(...params)
    .first<{ id: string; email: string }>();
}

/**
 * Whether this handset already opened an account and spent its free trial.
 * Clearing the app data wipes the stored id, so the id cannot answer this; the
 * fingerprint survives the wipe and is what ties the trial to the phone. The
 * answer never blocks a sign-up, it only decides whether a trial comes with it.
 */
export async function handsetTrialUsed(
  db: D1Database,
  fpHash: string,
  since: number,
): Promise<boolean> {
  if (!fpHash) return false;
  const row = await db
    .prepare("SELECT 1 AS used FROM device_bindings WHERE fp_hash = ? AND bound_at > ? LIMIT 1")
    .bind(fpHash, since)
    .first<{ used: number }>();
  return Boolean(row?.used);
}

/** A reinstalled app that proves it is the same handset takes the binding over. */
export async function rebindDevice(db: D1Database, userId: string, deviceId: string): Promise<void> {
  await db
    .prepare("UPDATE device_bindings SET device_id = ?, bound_at = ? WHERE user_id = ?")
    .bind(deviceId, Date.now(), userId)
    .run();
}

/**
 * 64-bit FNV-1a, used only to compare two values for equality later (a
 * network address and a handset fingerprint). Neither ever leaves the server
 * in the clear, and the compared value is the hash, not the original.
 */
export function hashPart(value: string): string {
  const text = `fixphone|${value}`;
  let high = 0x811c9dc5;
  let low = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    high = Math.imul(high ^ code, 0x01000193) >>> 0;
    low = Math.imul(low ^ (code + i * 31), 0x85ebca6b) >>> 0;
  }
  return high.toString(16).padStart(8, "0") + low.toString(16).padStart(8, "0");
}

export function maskEmail(email: string): string {
  const [name = "", domain = ""] = email.split("@");
  if (!domain) return "***";
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, Math.min(4, name.length - 2)))}@${domain}`;
}

/** Accounts use "phone@phone.local"; members read the tail, not an address. */
export function accountLabel(email: string): string {
  const [name = "", domain = ""] = email.split("@");
  if (domain === "phone.local" && name.length >= 4) return `الرقم المنتهي بـ ${name.slice(-4)}`;
  return maskEmail(email);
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

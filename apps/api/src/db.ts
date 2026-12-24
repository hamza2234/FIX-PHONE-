export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  role: string;
  status: string;
}

export interface SessionRow {
  sid: string;
  user_id: string;
  device_id: string | null;
  revoked_at: number | null;
}

export async function findUserByEmail(db: D1Database, email: string): Promise<UserRow | null> {
  return await db
    .prepare("SELECT id, email, password_hash, role, status FROM users WHERE email = ?")
    .bind(email.trim().toLowerCase())
    .first<UserRow>();
}

export async function findUserById(db: D1Database, id: string): Promise<UserRow | null> {
  return await db
    .prepare("SELECT id, email, password_hash, role, status FROM users WHERE id = ?")
    .bind(id)
    .first<UserRow>();
}

export async function insertUser(
  db: D1Database,
  user: { id: string; email: string; passwordHash: string; role: string; now: number },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO users (id, email, password_hash, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)",
    )
    .bind(user.id, user.email, user.passwordHash, user.role, user.now, user.now)
    .run();
}

export async function insertSession(
  db: D1Database,
  session: {
    sid: string;
    userId: string;
    deviceId: string | null;
    ip: string | null;
    userAgent: string | null;
    now: number;
  },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO sessions (sid, user_id, device_id, ip, user_agent, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      session.sid,
      session.userId,
      session.deviceId,
      session.ip,
      session.userAgent,
      session.now,
      session.now,
    )
    .run();
}

export async function getSession(db: D1Database, sid: string): Promise<SessionRow | null> {
  return await db
    .prepare("SELECT sid, user_id, device_id, revoked_at FROM sessions WHERE sid = ?")
    .bind(sid)
    .first<SessionRow>();
}

export async function revokeSession(db: D1Database, sid: string, now: number): Promise<void> {
  await db.prepare("UPDATE sessions SET revoked_at = ? WHERE sid = ? AND revoked_at IS NULL")
    .bind(now, sid)
    .run();
}

export async function revokeAllSessions(db: D1Database, userId: string, now: number): Promise<void> {
  await db
    .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
    .bind(now, userId)
    .run();
}

export async function touchSession(db: D1Database, sid: string, now: number): Promise<void> {
  await db.prepare("UPDATE sessions SET last_seen_at = ? WHERE sid = ?").bind(now, sid).run();
}

export async function activeDeviceIds(db: D1Database, userId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      "SELECT DISTINCT device_id FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND device_id IS NOT NULL",
    )
    .bind(userId)
    .all<{ device_id: string }>();
  return (results ?? []).map((row) => row.device_id);
}

export async function maxDevicesFor(db: D1Database, userId: string, now: number): Promise<number> {
  const row = await db
    .prepare(
      `SELECT p.max_devices AS max_devices
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
        WHERE s.user_id = ?
          AND s.status = 'active'
          AND (s.period_end IS NULL OR s.period_end > ?)
        ORDER BY s.period_end DESC
        LIMIT 1`,
    )
    .bind(userId, now)
    .first<{ max_devices: number }>();
  return row?.max_devices ?? 1;
}

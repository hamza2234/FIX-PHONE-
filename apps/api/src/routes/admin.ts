import { Hono } from "hono";
import { getAuth } from "../auth";
import type { AppEnv } from "../env";
import { requireAuth, requireOwner } from "../middleware/require-auth";

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.use("*", requireAuth, requireOwner);

adminRoutes.get("/overview", async (c) => {
  const [users, sessions, items, alerts] = await c.env.DB.batch<{ n: number }>([
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM "user"'),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM "session"'),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM items"),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM security_alerts WHERE status = 'open'"),
  ]);

  return c.json({
    users: users?.results?.[0]?.n ?? 0,
    sessions: sessions?.results?.[0]?.n ?? 0,
    items: items?.results?.[0]?.n ?? 0,
    openAlerts: alerts?.results?.[0]?.n ?? 0,
  });
});

adminRoutes.get("/users", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    `SELECT id, email, name, role, banned, "createdAt"
       FROM "user"
      WHERE (? = '' OR lower(email) LIKE '%' || ? || '%')
      ORDER BY "createdAt" DESC
      LIMIT 100`,
  )
    .bind(q, q)
    .all();
  return c.json({ users: results ?? [] });
});

// Frees the account's bound device: every session is deleted, so the next
// login from a new phone becomes the single bound device.
adminRoutes.post("/users/:id/revoke-sessions", async (c) => {
  const userId = c.req.param("id");
  const result = await c.env.DB.prepare('DELETE FROM "session" WHERE "userId" = ?')
    .bind(userId)
    .run();
  await audit(c.env.DB, c.get("user").id, "revoke_sessions", userId);
  return c.json({ ok: true, deleted: result.meta.changes ?? 0 });
});

adminRoutes.post("/users/:id/ban", async (c) => {
  const userId = c.req.param("id");
  await getAuth(c.env).api.banUser({
    body: { userId },
    headers: c.req.raw.headers,
  });
  await audit(c.env.DB, c.get("user").id, "ban_user", userId);
  return c.json({ ok: true });
});

adminRoutes.post("/users/:id/unban", async (c) => {
  const userId = c.req.param("id");
  await getAuth(c.env).api.unbanUser({
    body: { userId },
    headers: c.req.raw.headers,
  });
  await audit(c.env.DB, c.get("user").id, "unban_user", userId);
  return c.json({ ok: true });
});

async function audit(db: D1Database, actorId: string, action: string, target: string) {
  await db
    .prepare("INSERT INTO admin_audit_log (actor_id, action, target, detail, ts) VALUES (?, ?, ?, NULL, ?)")
    .bind(actorId, action, target, Date.now())
    .run();
}

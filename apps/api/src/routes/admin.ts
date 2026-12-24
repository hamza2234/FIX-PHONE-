import { Hono } from "hono";
import { getAuth } from "../auth";
import type { AppEnv } from "../env";
import {
  bytesToBase64,
  chunkCount,
  encryptChunk,
  generateDek,
  importKek,
  randomBytes,
  wrapDek,
} from "../lib/crypto";
import { chunkObjectKey } from "../lib/range";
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

adminRoutes.get("/plans", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, name, max_devices, quota_policy_id, is_active FROM plans ORDER BY max_devices",
  ).all();
  return c.json({ plans: results ?? [] });
});

// Subscription control lives here so plan changes never require touching D1 by hand.
adminRoutes.post("/users/:id/subscription", async (c) => {
  const userId = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const payload = body as { planId?: unknown; periodDays?: unknown } | null;
  if (!payload || typeof payload.planId !== "string") {
    return c.json({ error: "invalid_payload" }, 400);
  }

  const plan = await c.env.DB.prepare("SELECT id FROM plans WHERE id = ? AND is_active = 1")
    .bind(payload.planId)
    .first();
  if (!plan) return c.json({ error: "unknown_plan" }, 404);

  const periodDays = typeof payload.periodDays === "number" && payload.periodDays > 0
    ? Math.min(Math.floor(payload.periodDays), 3650)
    : 30;
  const now = Date.now();
  const periodEnd = now + periodDays * 24 * 60 * 60 * 1000;

  await c.env.DB.prepare(
    `INSERT INTO subscriptions (id, user_id, plan_id, status, period_end, created_at, updated_at)
     VALUES (?, ?, ?, 'active', ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET plan_id = excluded.plan_id, status = 'active',
       period_end = excluded.period_end, updated_at = excluded.updated_at`,
  )
    .bind(`sub_${userId}`, userId, payload.planId, periodEnd, now, now)
    .run();

  await audit(c.env.DB, c.get("user").id, "set_subscription", `${userId}:${payload.planId}`);
  return c.json({ ok: true, planId: payload.planId, periodEnd });
});

// Ingestion is the only writer of encrypted R2 objects: plaintext never leaves
// this Worker, and the DEK is wrapped with the KEK before it touches D1.
adminRoutes.post("/items", async (c) => {
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "invalid_form" }, 400);

  const sectionId = String(form.get("sectionId") ?? "");
  const title = String(form.get("title") ?? "").trim();
  const entry = form.get("file");
  const file =
    typeof entry === "object" && entry !== null && "arrayBuffer" in entry ? (entry as File) : null;
  if (!sectionId || !title || !file) {
    return c.json({ error: "section_title_file_required" }, 400);
  }

  const section = await c.env.DB.prepare("SELECT id FROM sections WHERE id = ?").bind(sectionId).first();
  if (!section) return c.json({ error: "unknown_section" }, 404);

  const plaintext = new Uint8Array(await file.arrayBuffer());
  if (plaintext.byteLength === 0) return c.json({ error: "empty_file" }, 400);

  const dek = generateDek();
  const fileNonce = randomBytes(8);
  const r2Key = `items/${crypto.randomUUID()}`;
  const total = chunkCount(plaintext.byteLength);

  for (let index = 0; index < total; index += 1) {
    const start = index * 1024 * 1024;
    const slice = plaintext.slice(start, start + 1024 * 1024);
    await c.env.CONTENT.put(chunkObjectKey(r2Key, index), encryptChunk(dek, fileNonce, index, slice));
  }

  const wrapped = wrapDek(dek, importKek(c.env.CONTENT_KEK), 1);
  const itemId = crypto.randomUUID();
  const now = Date.now();

  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO items (id, section_id, title, r2_key, mime, bytes, chunks, sensitivity, is_honeytoken, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'normal', 0, ?)",
    ).bind(itemId, sectionId, title, r2Key, file.type || "application/octet-stream", plaintext.byteLength, total, now),
    c.env.DB.prepare(
      "INSERT INTO object_keys (item_id, kek_version, wrapped_dek, wrap_iv, file_nonce, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(itemId, wrapped.kekVersion, wrapped.data, wrapped.iv, bytesToBase64(fileNonce), now),
  ]);

  await audit(c.env.DB, c.get("user").id, "ingest_item", itemId);
  return c.json({ id: itemId, chunks: total, bytes: plaintext.byteLength }, 201);
});

// One-off migration: copies objects out of the legacy library bucket and
// re-stores them encrypted. The legacy bucket is only ever read.
adminRoutes.post("/import-legacy", async (c) => {
  const legacy = c.env.CONTENT_LEGACY;
  if (!legacy) return c.json({ error: "legacy_binding_missing" }, 400);

  const body = (await c.req.json().catch(() => null)) as
    | { sectionId?: string; items?: { key: string; title: string }[] }
    | null;
  const sectionId = String(body?.sectionId ?? "");
  const items = body?.items ?? [];
  if (!sectionId || items.length === 0) return c.json({ error: "section_and_items_required" }, 400);

  const section = await c.env.DB.prepare("SELECT id FROM sections WHERE id = ?").bind(sectionId).first();
  if (!section) return c.json({ error: "unknown_section" }, 404);

  const results: { key: string; ok: boolean; error?: string; id?: string; matched?: string }[] = [];

  for (const item of items.slice(0, 25)) {
    const candidates = [
      item.key,
      `schematics/${item.key}`,
      `pdf/${item.key}`,
      `${sectionId}/${item.key}`,
      `${sectionId.toUpperCase()}/${item.key}`,
    ];

    let object: R2ObjectBody | null = null;
    let matched = "";
    for (const candidate of candidates) {
      const found = await legacy.get(candidate);
      if (found) {
        object = found;
        matched = candidate;
        break;
      }
    }
    if (!object) {
      results.push({ key: item.key, ok: false, error: "not_found" });
      continue;
    }

    const plaintext = new Uint8Array(await object.arrayBuffer());
    const dek = generateDek();
    const fileNonce = randomBytes(8);
    const r2Key = `items/${crypto.randomUUID()}`;
    const total = chunkCount(plaintext.byteLength);

    for (let index = 0; index < total; index += 1) {
      const start = index * 1024 * 1024;
      const slice = plaintext.slice(start, start + 1024 * 1024);
      await c.env.CONTENT.put(chunkObjectKey(r2Key, index), encryptChunk(dek, fileNonce, index, slice));
    }

    const wrapped = wrapDek(dek, importKek(c.env.CONTENT_KEK), 1);
    const itemId = crypto.randomUUID();
    const now = Date.now();

    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO items (id, section_id, title, r2_key, mime, bytes, chunks, sensitivity, is_honeytoken, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'normal', 0, ?)",
      ).bind(itemId, sectionId, item.title, r2Key, "application/pdf", plaintext.byteLength, total, now),
      c.env.DB.prepare(
        "INSERT INTO object_keys (item_id, kek_version, wrapped_dek, wrap_iv, file_nonce, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(itemId, wrapped.kekVersion, wrapped.data, wrapped.iv, bytesToBase64(fileNonce), now),
    ]);

    results.push({ key: item.key, ok: true, id: itemId, matched });
  }

  await audit(c.env.DB, c.get("user").id, "import_legacy", `${results.filter((r) => r.ok).length}/${items.length}`);
  return c.json({ imported: results.filter((r) => r.ok).length, results });
});

adminRoutes.delete("/items/:id", async (c) => {
  const itemId = c.req.param("id");
  const item = await c.env.DB.prepare("SELECT r2_key, chunks FROM items WHERE id = ?")
    .bind(itemId)
    .first<{ r2_key: string; chunks: number }>();
  if (!item) return c.json({ error: "not_found" }, 404);

  const keys = Array.from({ length: item.chunks }, (_, index) => chunkObjectKey(item.r2_key, index));
  await c.env.CONTENT.delete(keys);
  await c.env.DB.prepare("DELETE FROM items WHERE id = ?").bind(itemId).run();
  await audit(c.env.DB, c.get("user").id, "delete_item", itemId);
  return c.json({ ok: true, chunks: keys.length });
});

async function audit(db: D1Database, actorId: string, action: string, target: string) {
  await db
    .prepare("INSERT INTO admin_audit_log (actor_id, action, target, detail, ts) VALUES (?, ?, ?, NULL, ?)")
    .bind(actorId, action, target, Date.now())
    .run();
}

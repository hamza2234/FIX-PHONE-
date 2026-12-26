import { Hono } from "hono";
import type { D1Database } from "@cloudflare/workers-types";
import { configValue, grantDays, lockMode, setConfig, trialDays } from "../lib/access";
import { releaseDevice } from "../lib/device-binding";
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
    `SELECT u.id, u.email, u.name, u.role, u.country, u.banned, u."banReason", u."createdAt",
            b.device_id, b.bound_at,
            s.plan_id, s.period_end
       FROM "user" u
       LEFT JOIN device_bindings b ON b.user_id = u.id
       LEFT JOIN subscriptions s ON s.id = 'sub_' || u.id
      WHERE (? = '' OR lower(u.email) LIKE '%' || ? || '%')
      ORDER BY u."createdAt" DESC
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
  // Support's "release device" also clears the binding, so the user can sign in
  // on a new phone once we have confirmed it is really them.
  await releaseDevice(c.env.DB, userId);
  await audit(c.env.DB, c.get("user").id, "revoke_sessions", userId);
  return c.json({ ok: true, deleted: result.meta.changes ?? 0 });
});

// The narrow version of the call above: keep the account signed in where it is,
// free the phone so it can hold a different account.
adminRoutes.post("/users/:id/release-device", async (c) => {
  const userId = c.req.param("id");
  await releaseDevice(c.env.DB, userId);
  await audit(c.env.DB, c.get("user").id, "release_device", userId);
  return c.json({ ok: true });
});

adminRoutes.post("/users/:id/ban", async (c) => {
  const userId = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as { reason?: string };
  // Written straight to D1: the library refuses banned accounts on every request,
  // and their sessions go immediately so a live token cannot outlive the ban.
  await c.env.DB.prepare(
    'UPDATE "user" SET banned = 1, "banReason" = ?, "banExpires" = NULL, "updatedAt" = ? WHERE id = ?',
  )
    .bind((body.reason ?? "owner decision").slice(0, 200), new Date().toISOString(), userId)
    .run();
  await c.env.DB.prepare('DELETE FROM "session" WHERE "userId" = ?').bind(userId).run();
  // The phone stays claimed by the banned account on purpose: releasing it here
  // would let the same handset open a fresh account and a fresh trial.
  await audit(c.env.DB, c.get("user").id, "ban_user", userId);
  return c.json({ ok: true });
});

adminRoutes.post("/users/:id/unban", async (c) => {
  const userId = c.req.param("id");
  await c.env.DB.prepare(
    'UPDATE "user" SET banned = 0, "banReason" = NULL, "banExpires" = NULL, "updatedAt" = ? WHERE id = ?',
  )
    .bind(new Date().toISOString(), userId)
    .run();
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

adminRoutes.get("/sessions", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s."userId", s."deviceId", s."ipAddress", s."createdAt", s."expiresAt", u.email
       FROM "session" s LEFT JOIN "user" u ON u.id = s."userId"
      WHERE (? = '' OR lower(u.email) LIKE '%' || ? || '%')
      ORDER BY s."createdAt" DESC LIMIT 100`,
  )
    .bind(q, q)
    .all();
  return c.json({ sessions: results ?? [] });
});

adminRoutes.get("/subscriptions", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s.user_id, s.status, s.period_end, u.email, p.name AS plan, p.max_devices
       FROM subscriptions s
       LEFT JOIN "user" u ON u.id = s.user_id
       LEFT JOIN plans p ON p.id = s.plan_id
      ORDER BY s.updated_at DESC LIMIT 200`,
  ).all();
  return c.json({ subscriptions: results ?? [] });
});

adminRoutes.get("/alerts", async (c) => {
  const status = (c.req.query("status") ?? "open").toLowerCase();
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.user_id, a.rule, a.severity, a.evidence, a.status, a.ts, u.email
       FROM security_alerts a LEFT JOIN "user" u ON u.id = a.user_id
      WHERE (? = 'all' OR a.status = ?)
      ORDER BY a.ts DESC LIMIT 200`,
  )
    .bind(status, status)
    .all();
  return c.json({ alerts: results ?? [] });
});

adminRoutes.post("/alerts/:id/ack", async (c) => {
  const id = Number(c.req.param("id"));
  await c.env.DB.prepare("UPDATE security_alerts SET status = 'ack' WHERE id = ?").bind(id).run();
  await audit(c.env.DB, c.get("user").id, "ack_alert", String(id));
  return c.json({ ok: true });
});

adminRoutes.get("/audit", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT l.id, l.actor_id, l.action, l.target, l.detail, l.ts, u.email
       FROM admin_audit_log l LEFT JOIN "user" u ON u.id = l.actor_id
      ORDER BY l.ts DESC LIMIT 200`,
  ).all();
  return c.json({ entries: results ?? [] });
});

// Who is pulling what right now: the bulk-extraction page of the dashboard.
adminRoutes.get("/usage", async (c) => {
  const hours = Math.min(720, Math.max(1, Number(c.req.query("hours") ?? 24)));
  const since = Date.now() - hours * 3600 * 1000;
  const { results } = await c.env.DB.prepare(
    `SELECT e.user_id, u.email,
            SUM(CASE WHEN e.action = 'view' THEN 1 ELSE 0 END) AS views,
            SUM(CASE WHEN e.action = 'denied' THEN 1 ELSE 0 END) AS denied,
            COUNT(DISTINCT e.item_id) AS items,
            SUM(e.bytes) AS bytes
       FROM access_events e LEFT JOIN "user" u ON u.id = e.user_id
      WHERE e.ts >= ? GROUP BY e.user_id
      ORDER BY items DESC, views DESC LIMIT 100`,
  )
    .bind(since)
    .all();
  return c.json({ hours, since, usage: results ?? [] });
});

adminRoutes.get("/library", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const [sections, items] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT s.id, s.title, COUNT(i.id) AS items, COALESCE(SUM(i.bytes), 0) AS bytes
         FROM sections s LEFT JOIN items i ON i.section_id = s.id
        GROUP BY s.id ORDER BY s.sort, s.title`,
    ),
    c.env.DB.prepare(
      `SELECT i.id, i.title, i.section_id, i.mime, i.bytes, i.is_honeytoken, i.created_at
         FROM items i
        WHERE (? = '' OR lower(i.title) LIKE '%' || ? || '%' OR lower(i.r2_key) LIKE '%' || ? || '%')
        ORDER BY i.created_at DESC LIMIT 100`,
    ).bind(q, q, q),
  ]);
  return c.json({ sections: sections?.results ?? [], items: items?.results ?? [] });
});

adminRoutes.get("/policies", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM quota_policies ORDER BY id").all();
  return c.json({ policies: results ?? [] });
});

adminRoutes.post("/policies/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json<{
    distinct_items_per_day?: number;
    section_coverage_pct?: number;
    max_concurrent?: number;
    max_bytes_per_day?: number;
  }>();
  await c.env.DB.prepare(
    `UPDATE quota_policies
        SET distinct_items_per_day = COALESCE(?, distinct_items_per_day),
            section_coverage_pct = COALESCE(?, section_coverage_pct),
            max_concurrent = COALESCE(?, max_concurrent),
            max_bytes_per_day = COALESCE(?, max_bytes_per_day)
      WHERE id = ?`,
  )
    .bind(
      body.distinct_items_per_day ?? null,
      body.section_coverage_pct ?? null,
      body.max_concurrent ?? null,
      body.max_bytes_per_day ?? null,
      id,
    )
    .run();
  await audit(c.env.DB, c.get("user").id, "update_policy", id + " " + JSON.stringify(body));
  return c.json({ ok: true });
});

adminRoutes.get("/storage", async (c) => {
  const [items, keys, events, honey] = await c.env.DB.batch<{ n: number; bytes: number }>([
    c.env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS bytes FROM items"),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM object_keys"),
    c.env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS bytes FROM access_events WHERE ts >= ?").bind(
      Date.now() - 86400000,
    ),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM items WHERE is_honeytoken = 1"),
  ]);
  return c.json({
    items: items?.results?.[0]?.n ?? 0,
    bytes: items?.results?.[0]?.bytes ?? 0,
    encrypted: keys?.results?.[0]?.n ?? 0,
    eventsToday: events?.results?.[0]?.n ?? 0,
    bytesToday: events?.results?.[0]?.bytes ?? 0,
    honeytokens: honey?.results?.[0]?.n ?? 0,
  });
});

/* ---------- التحكم في التطبيق: القفل والهدايا ---------- */

adminRoutes.get("/access", async (c) => {
  const now = Date.now();
  const [mode, trial, counts] = await Promise.all([
    lockMode(c.env.DB),
    trialDays(c.env.DB),
    c.env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM "user" WHERE role NOT IN ('owner','admin')) AS users,
         (SELECT COUNT(DISTINCT user_id) FROM subscriptions
            WHERE status = 'active' AND (period_end IS NULL OR period_end > ?)) AS covered,
         (SELECT COUNT(*) FROM "user" u WHERE u.role NOT IN ('owner','admin')
            AND NOT EXISTS (SELECT 1 FROM subscriptions s
              WHERE s.user_id = u.id AND s.status = 'active'
                AND (s.period_end IS NULL OR s.period_end > ?))) AS expired`,
    )
      .bind(now, now)
      .first<{ users: number; covered: number; expired: number }>(),
  ]);
  return c.json({
    mode,
    trial_days: trial,
    users: counts?.users ?? 0,
    covered: counts?.covered ?? 0,
    expired: counts?.expired ?? 0,
  });
});

adminRoutes.post("/access", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { mode?: string; trial_days?: number };
  if (body.mode) {
    if (!["off", "subscribers", "closed"].includes(body.mode)) return c.json({ error: "bad_mode" }, 400);
    await setConfig(c.env.DB, "lock_mode", body.mode);
  }
  const requested = Number(body.trial_days);
  if (body.trial_days !== undefined && body.trial_days !== null && !Number.isNaN(requested)) {
    const days = Math.max(0, Math.min(3650, Math.round(requested)));
    await setConfig(c.env.DB, "trial_days", String(days));
  }
  await audit(c.env.DB, c.get("user").id, "access_policy", JSON.stringify(body));
  return c.json({ ok: true, mode: await lockMode(c.env.DB), trial_days: await trialDays(c.env.DB) });
});

adminRoutes.post("/gift", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    scope?: string;
    days?: number;
    email?: string;
  };
  const days = Math.round(Number(body.days) || 0);
  if (days < 1 || days > 3650) return c.json({ error: "bad_days" }, 400);
  const scope = body.scope ?? "expired";
  const now = Date.now();

  let rows: { id: string }[] = [];
  if (scope === "user") {
    const email = (body.email ?? "").trim().toLowerCase();
    if (!email) return c.json({ error: "email_required" }, 400);
    const one = await c.env.DB.prepare('SELECT id FROM "user" WHERE lower(email) = ?')
      .bind(email)
      .first<{ id: string }>();
    if (!one) return c.json({ error: "not_found" }, 404);
    rows = [one];
  } else if (scope === "all") {
    rows = (await c.env.DB.prepare(
      `SELECT id FROM "user" WHERE role NOT IN ('owner','admin') LIMIT 5000`,
    ).all<{ id: string }>()).results ?? [];
  } else if (scope === "free") {
    rows = (await c.env.DB.prepare(
      `SELECT DISTINCT u.id FROM "user" u
         JOIN subscriptions s ON s.user_id = u.id AND s.status = 'active'
         JOIN plans p ON p.id = s.plan_id AND p.id = 'free'
        WHERE u.role NOT IN ('owner','admin') LIMIT 5000`,
    ).all<{ id: string }>()).results ?? [];
  } else {
    rows = (await c.env.DB.prepare(
      `SELECT u.id FROM "user" u WHERE u.role NOT IN ('owner','admin')
          AND NOT EXISTS (SELECT 1 FROM subscriptions s
            WHERE s.user_id = u.id AND s.status = 'active'
              AND (s.period_end IS NULL OR s.period_end > ?)) LIMIT 5000`,
    )
      .bind(now)
      .all<{ id: string }>()).results ?? [];
  }

  for (const row of rows) {
    c.executionCtx.waitUntil(grantDays(c.env.DB, row.id, days));
  }
  await audit(c.env.DB, c.get("user").id, "gift_days", `${scope}:${days}:${rows.length}`);
  return c.json({ ok: true, granted: rows.length, days });
});

adminRoutes.post("/announcement", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { title?: string; text?: string };
  const text = (body.text ?? "").trim().slice(0, 1200);
  const title = (body.title ?? "").trim().slice(0, 120);
  await setConfig(c.env.DB, "announce_text", text);
  await setConfig(c.env.DB, "announce_title", text ? title : "");
  await audit(c.env.DB, c.get("user").id, "announcement", text.slice(0, 80));
  return c.json({ ok: true, title: text ? title : "", text });
});

/* ---------- ملف الحساب: بحث وتفاصيل وتفعيل ---------- */

async function findAccount(db: D1Database, q: string) {
  const key = q.trim();
  if (!key) return null;
  return db
    .prepare('SELECT id, email, name, role, banned, "createdAt" FROM "user" WHERE id = ? OR lower(email) = ?')
    .bind(key, key.toLowerCase())
    .first<{ id: string; email: string; name: string | null; role: string | null; banned: number | null; createdAt: string }>();
}

adminRoutes.get("/account", async (c) => {
  const account = await findAccount(c.env.DB, c.req.query("q") ?? "");
  if (!account) return c.json({ error: "not_found" }, 404);
  const now = Date.now();

  const [sub, device, sessions, usage, alerts] = await Promise.all([
    c.env.DB.prepare(
      `SELECT s.plan_id, p.name AS plan_name, s.status, s.period_end
         FROM subscriptions s LEFT JOIN plans p ON p.id = s.plan_id
        WHERE s.user_id = ? ORDER BY s.period_end DESC LIMIT 1`,
    )
      .bind(account.id)
      .first<{ plan_id: string; plan_name: string | null; status: string; period_end: number | null }>(),
    c.env.DB.prepare("SELECT device_id, bound_at FROM device_bindings WHERE user_id = ?")
      .bind(account.id)
      .first<{ device_id: string; bound_at: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total, MAX("updatedAt") AS last_active, MAX("ipAddress") AS ip,
              MAX("deviceId") AS device
         FROM "session" WHERE "userId" = ?`,
    )
      .bind(account.id)
      .first<{ total: number; last_active: string | null; ip: string | null; device: string | null }>(),
    c.env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM access_events WHERE user_id = ? AND action <> 'denied' AND ts > ?) AS views_today,
         (SELECT COUNT(*) FROM access_events WHERE user_id = ? AND action = 'denied' AND ts > ?) AS denials_today,
         (SELECT COUNT(*) FROM access_events WHERE user_id = ? AND action = 'denied') AS denials_total,
         (SELECT MAX(ts) FROM access_events WHERE user_id = ?) AS last_view,
         (SELECT COUNT(DISTINCT item_id) FROM access_events WHERE user_id = ?) AS items_seen`,
    )
      .bind(account.id, now - 86400000, account.id, now - 86400000, account.id, account.id, account.id)
      .first<{
        views_today: number;
        denials_today: number;
        denials_total: number;
        last_view: number | null;
        items_seen: number;
      }>(),
    c.env.DB.prepare(
      "SELECT rule, severity, ts FROM security_alerts WHERE user_id = ? ORDER BY ts DESC LIMIT 3",
    )
      .bind(account.id)
      .all<{ rule: string; severity: string; ts: number }>(),
  ]);

  const active = Boolean(sub && sub.status === "active" && (sub.period_end === null || sub.period_end > now));
  return c.json({
    user: {
      id: account.id,
      email: account.email,
      name: account.name,
      role: account.role ?? "user",
      banned: Boolean(account.banned),
      created_at: account.createdAt,
    },
    subscription: sub
      ? {
          plan_id: sub.plan_id,
          plan_name: sub.plan_name ?? sub.plan_id,
          status: sub.status,
          period_end: sub.period_end,
          active,
          days_left: active && sub.period_end ? Math.max(0, Math.ceil((sub.period_end - now) / 86400000)) : 0,
        }
      : null,
    device: device ?? null,
    sessions: {
      total: sessions?.total ?? 0,
      last_active: sessions?.last_active ?? null,
      ip: sessions?.ip ?? null,
      device: sessions?.device ?? null,
    },
    usage: usage ?? { views_today: 0, denials_today: 0, denials_total: 0, last_view: null, items_seen: 0 },
    alerts: alerts.results ?? [],
  });
});

adminRoutes.post("/account/activate", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { q?: string; days?: number; plan?: string };
  const account = await findAccount(c.env.DB, body.q ?? "");
  if (!account) return c.json({ error: "not_found" }, 404);
  const days = Math.round(Number(body.days) || 0);
  if (days < 1 || days > 3650) return c.json({ error: "bad_days" }, 400);
  const planId = (body.plan ?? "pro").trim();
  const plan = await c.env.DB.prepare("SELECT id FROM plans WHERE id = ?")
    .bind(planId)
    .first<{ id: string }>();
  if (!plan) return c.json({ error: "bad_plan" }, 400);

  const now = Date.now();
  const end = now + days * 86400000;
  // A subscription is a single live period per user, so an activation replaces
  // whatever ran before instead of stacking on a corrupt row.
  await c.env.DB.prepare("UPDATE subscriptions SET status = 'canceled', updated_at = ? WHERE user_id = ?")
    .bind(now, account.id)
    .run();
  await c.env.DB.prepare(
    `INSERT INTO subscriptions (id, user_id, plan_id, status, period_end, created_at, updated_at)
     VALUES (?, ?, ?, 'active', ?, ?, ?)`,
  )
    .bind(`sub_${crypto.randomUUID()}`, account.id, planId, end, now, now)
    .run();
  await audit(c.env.DB, c.get("user").id, "activate", `${account.email}:${planId}:${days}`);
  return c.json({ ok: true, plan: planId, days, period_end: end });
});

adminRoutes.post("/account/expire", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { q?: string };
  const account = await findAccount(c.env.DB, body.q ?? "");
  if (!account) return c.json({ error: "not_found" }, 404);
  const now = Date.now();
  await c.env.DB.prepare(
    "UPDATE subscriptions SET status = 'expired', period_end = ?, updated_at = ? WHERE user_id = ?",
  )
    .bind(now, now, account.id)
    .run();
  await audit(c.env.DB, c.get("user").id, "expire", account.email);
  return c.json({ ok: true });
});

adminRoutes.post("/support", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { phone?: string };
  // Only digits survive: wa.me needs the full international number, no plus or spaces.
  const phone = (body.phone ?? "").replace(/[^0-9]/g, "").slice(0, 15);
  if (phone && phone.length < 8) return c.json({ error: "bad_phone" }, 400);
  await setConfig(c.env.DB, "support_phone", phone);
  await audit(c.env.DB, c.get("user").id, "support_phone", phone);
  return c.json({ ok: true, phone });
});

adminRoutes.post("/app-version", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { min_version?: string; store_url?: string };
  const minVersion = (body.min_version ?? "").trim();
  const storeUrl = (body.store_url ?? "").trim();
  if (minVersion && !/^\d+(\.\d+){0,3}$/.test(minVersion)) return c.json({ error: "bad_version" }, 400);
  if (storeUrl && !/^https:\/\/[^\s]+$/.test(storeUrl)) return c.json({ error: "bad_url" }, 400);
  await setConfig(c.env.DB, "min_app_version", minVersion);
  await setConfig(c.env.DB, "store_url", storeUrl);
  await audit(c.env.DB, c.get("user").id, "app_version", `${minVersion}:${storeUrl}`);
  return c.json({ ok: true, min_version: minVersion, store_url: storeUrl });
});

/* ---------- تحرير التوافقات: صف أو نص ---------- */

/** Same rules the owner learned in PhoneX: one model per line, duplicates merged. */
function normalizeModel(value: string): string {
  return String(value || "").toLowerCase().replace(/[\s\-_]+/g, "");
}

function cleanModels(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : String(input ?? "").split(/[\n\r]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const model = String(item || "").replace(/\s+/g, " ").trim();
    if (!model) continue;
    const key = normalizeModel(model);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(model);
  }
  return out;
}

adminRoutes.post("/compat/rows", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    brand?: string;
    type?: string;
    sub?: string;
    models?: unknown;
  };
  const brand = (body.brand ?? "").trim().toLowerCase();
  const type = (body.type ?? "").trim().toUpperCase();
  const models = cleanModels(body.models);
  if (!brand || !type || models.length === 0) return c.json({ error: "missing_fields" }, 400);
  const next = await c.env.DB.prepare("SELECT COALESCE(MAX(sort), 0) + 1 AS next FROM compat_rows")
    .first<{ next: number }>();
  const id = `new_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  await c.env.DB.prepare(
    "INSERT INTO compat_rows (id, brand, type, sub, models, sort) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, brand, type, (body.sub ?? "").trim(), JSON.stringify(models), next?.next ?? 9000)
    .run();
  await audit(c.env.DB, c.get("user").id, "compat_add", `${id}:${brand}:${type}:${models.length}`);
  return c.json({ ok: true, id, models });
});

adminRoutes.post("/compat/rows/:id", async (c) => {
  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as { models?: unknown };
  const models = cleanModels(body.models);
  if (models.length === 0) return c.json({ error: "empty_row" }, 400);
  const res = await c.env.DB.prepare("UPDATE compat_rows SET models = ? WHERE id = ?")
    .bind(JSON.stringify(models), id)
    .run();
  if (!res.meta.changes) return c.json({ error: "not_found" }, 404);
  await audit(c.env.DB, c.get("user").id, "compat_edit", `${id}:${models.length}`);
  return c.json({ ok: true, id, models });
});

adminRoutes.post("/compat/rows/:id/delete", async (c) => {
  const id = c.req.param("id");
  const res = await c.env.DB.prepare("DELETE FROM compat_rows WHERE id = ?").bind(id).run();
  if (!res.meta.changes) return c.json({ error: "not_found" }, 404);
  await audit(c.env.DB, c.get("user").id, "compat_delete", id);
  return c.json({ ok: true });
});

adminRoutes.post("/announcement/image", async (c) => {
  const form = await c.req.formData().catch(() => null);
  const entry = form?.get("image");
  if (!entry || typeof entry === "string") return c.json({ error: "no_file" }, 400);
  const file = entry as File;
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return c.json({ error: "bad_type" }, 400);
  if (file.size > 3 * 1024 * 1024) return c.json({ error: "too_large" }, 413);

  const previous = await configValue(c.env.DB, "announce_image", "");
  const key = `announcement/${Date.now()}.${file.type.split("/")[1]}`;
  await c.env.CONTENT.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type, cacheControl: "public, max-age=31536000, immutable" },
  });
  await setConfig(c.env.DB, "announce_image", key);
  await setConfig(c.env.DB, "announce_image_at", String(Date.now()));
  if (previous && previous !== key) await c.env.CONTENT.delete(previous);
  await audit(c.env.DB, c.get("user").id, "announcement_image", key);
  return c.json({ ok: true, image: `/v1/announcement/image?v=${Date.now()}` });
});

adminRoutes.post("/announcement/image/clear", async (c) => {
  const previous = await configValue(c.env.DB, "announce_image", "");
  await setConfig(c.env.DB, "announce_image", "");
  await setConfig(c.env.DB, "announce_image_at", "");
  if (previous) await c.env.CONTENT.delete(previous);
  await audit(c.env.DB, c.get("user").id, "announcement_image_clear", previous);
  return c.json({ ok: true });
});

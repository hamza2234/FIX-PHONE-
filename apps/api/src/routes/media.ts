import { Hono } from "hono";
import type { AppEnv, AuthUser } from "../env";
import { base64ToBytes, CHUNK_SIZE, decryptChunk, importKek, unwrapDek } from "../lib/crypto";
import { decideEntitlement } from "../lib/entitlement";
import type { QuotaDecision, QuotaPolicy } from "../lib/quota";
import { chunkObjectKey, chunkSpan, parseRange, sliceWithinChunk } from "../lib/range";
import { requireAuth } from "../middleware/require-auth";

const ABUSE_DENIALS_PER_DAY = 5;

interface ItemRow {
  id: string;
  section_id: string;
  r2_key: string;
  mime: string;
  bytes: number;
  chunks: number;
  storage: string;
  is_honeytoken: number;
  section_total: number;
}

interface KeyRow {
  kek_version: number;
  wrapped_dek: string;
  wrap_iv: string;
  file_nonce: string;
}

export const mediaRoutes = new Hono<AppEnv>();

mediaRoutes.use("*", requireAuth);

mediaRoutes.get("/:itemId", async (c) => {
  const user = c.get("user");
  const itemId = c.req.param("itemId");
  const now = Date.now();

  const item = await c.env.DB.prepare(
    `SELECT id, section_id, r2_key, mime, bytes, chunks, storage, is_honeytoken,
            (SELECT COUNT(*) FROM items WHERE section_id = items.section_id) AS section_total
       FROM items WHERE id = ?`,
  )
    .bind(itemId)
    .first<ItemRow>();

  if (!item) return c.json({ error: "not_found" }, 404);

  if (item.is_honeytoken === 1) {
    c.executionCtx.waitUntil(flagHoneytoken(c.env.DB, user.id, itemId));
    return c.json({ error: "forbidden" }, 403);
  }

  const staffUser = user.role === "owner" || user.role === "admin";
  const entitlement: { allowed: boolean; reason?: string } = staffUser
    ? { allowed: true }
    : await resolveEntitlement(c.env.DB, user, item, now);
  if (!entitlement.allowed) {
    c.executionCtx.waitUntil(recordDenial(c.env.DB, user.id, itemId, c.get("sid") ?? "", c.req.header("cf-connecting-ip") ?? null));
    return c.json({ error: "not_entitled", reason: entitlement.reason }, 403);
  }

  const parsed = parseRange(c.req.header("range"), item.bytes);
  if (parsed === "invalid") {
    return new Response(JSON.stringify({ error: "bad_range" }), {
      status: 416,
      headers: { "content-type": "application/json", "content-range": `bytes */${item.bytes}` },
    });
  }

  const effective = parsed ?? { start: 0, end: item.bytes - 1 };
  const length = effective.end - effective.start + 1;

  const staff = staffUser;
  const decision = staff
    ? ({ allow: true } as const)
    : await reserveQuota(c, user.id, await loadPolicy(c.env.DB, user.id, now), {
        itemId,
        sectionId: item.section_id,
        bytes: length,
        sectionTotal: item.section_total,
      });

  if (!decision.allow) {
    c.executionCtx.waitUntil(recordDenial(c.env.DB, user.id, itemId, c.get("sid") ?? "", c.req.header("cf-connecting-ip") ?? null));
    return c.json({ error: "quota_exceeded", reason: decision.reason }, 429);
  }

  if (item.storage === "legacy") {
    const legacy = c.env.CONTENT_LEGACY;
    if (!legacy) {
      if (!staff) c.executionCtx.waitUntil(releaseQuota(c, user.id));
      return c.json({ error: "content_unavailable" }, 503);
    }
    const object = await legacy.get(item.r2_key, {
      range: { offset: effective.start, length },
    });
    if (!object) {
      if (!staff) c.executionCtx.waitUntil(releaseQuota(c, user.id));
      return c.json({ error: "content_unavailable" }, 503);
    }
    c.executionCtx.waitUntil(
      (async () => {
        if (!staff) await releaseQuota(c, user.id);
        await logAccess(c.env.DB, {
          userId: user.id,
          itemId,
          action: "view",
          bytes: length,
          sid: c.get("sid") ?? "",
          ip: c.req.header("cf-connecting-ip") ?? null,
        });
      })(),
    );
    return new Response(object.body, {
      status: parsed ? 206 : 200,
      headers: {
        "content-type": item.mime,
        "content-length": String(length),
        "cache-control": "no-store",
        "accept-ranges": "bytes",
        ...(parsed ? { "content-range": `bytes ${effective.start}-${effective.end}/${item.bytes}` } : {}),
      },
    });
  }

  const keys = await c.env.DB.prepare(
    "SELECT kek_version, wrapped_dek, wrap_iv, file_nonce FROM object_keys WHERE item_id = ?",
  )
    .bind(itemId)
    .first<KeyRow>();

  if (!keys) {
    if (!staff) c.executionCtx.waitUntil(releaseQuota(c, user.id));
    return c.json({ error: "content_unavailable" }, 503);
  }

  const dek = unwrapDek(
    { kekVersion: keys.kek_version, iv: keys.wrap_iv, data: keys.wrapped_dek },
    importKek(c.env.CONTENT_KEK),
  );
  const fileNonce = base64ToBytes(keys.file_nonce);
  const span = chunkSpan(effective, CHUNK_SIZE);

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();

  const pump = async () => {
    for (let index = span.first; index <= span.last; index += 1) {
      const object = await c.env.CONTENT.get(chunkObjectKey(item.r2_key, index));
      if (!object) throw new Error("missing_chunk");
      const plain = decryptChunk(dek, fileNonce, index, new Uint8Array(await object.arrayBuffer()));
      const slice = sliceWithinChunk(effective, index, CHUNK_SIZE);
      await writer.write(plain.slice(slice.start, slice.end + 1));
    }
    await writer.close();
  };

  const finish = async (ok: boolean) => {
    if (!staff) await releaseQuota(c, user.id);
    await logAccess(c.env.DB, {
      userId: user.id,
      itemId,
      action: ok ? "view" : "denied",
      bytes: ok ? length : 0,
      sid: c.get("sid") ?? "",
      ip: c.req.header("cf-connecting-ip") ?? null,
    });
  };

  c.executionCtx.waitUntil(
    pump()
      .then(() => finish(true))
      .catch(async () => {
        try {
          await writer.abort();
        } catch {
          /* stream already closed */
        }
        await finish(false);
      }),
  );

  const headers: Record<string, string> = {
    "content-type": item.mime,
    "content-length": String(length),
    "accept-ranges": "bytes",
    "cache-control": "no-store",
    "content-disposition": "inline",
    "x-content-type-options": "nosniff",
  };
  if (parsed) headers["content-range"] = `bytes ${effective.start}-${effective.end}/${item.bytes}`;

  return new Response(readable, { status: parsed ? 206 : 200, headers });
});

async function resolveEntitlement(db: D1Database, user: AuthUser, item: ItemRow, now: number) {
  const subscription = await db
    .prepare(
      `SELECT p.id AS plan_id
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
        WHERE s.user_id = ?
          AND s.status = 'active'
          AND (s.period_end IS NULL OR s.period_end > ?)
        ORDER BY s.period_end DESC
        LIMIT 1`,
    )
    .bind(user.id, now)
    .first<{ plan_id: string }>();

  const planSections = subscription
    ? (
        await db
          .prepare("SELECT section_id FROM plan_sections WHERE plan_id = ?")
          .bind(subscription.plan_id)
          .all<{ section_id: string }>()
      ).results.map((row) => row.section_id)
    : [];

  const grant = await db
    .prepare("SELECT effect FROM item_grants WHERE user_id = ? AND item_id = ?")
    .bind(user.id, item.id)
    .first<{ effect: "allow" | "deny" }>();

  return decideEntitlement({
    role: user.role,
    hasActiveSubscription: Boolean(subscription),
    planSections,
    grants: grant ? [{ itemId: item.id, effect: grant.effect }] : [],
    itemId: item.id,
    sectionId: item.section_id,
  });
}

async function loadPolicy(db: D1Database, userId: string, now: number): Promise<QuotaPolicy> {
  const row = await db
    .prepare(
      `SELECT q.distinct_items_per_day, q.section_coverage_pct, q.max_concurrent, q.max_bytes_per_day
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
         JOIN quota_policies q ON q.id = p.quota_policy_id
        WHERE s.user_id = ?
          AND s.status = 'active'
          AND (s.period_end IS NULL OR s.period_end > ?)
        ORDER BY s.period_end DESC
        LIMIT 1`,
    )
    .bind(userId, now)
    .first<{
      distinct_items_per_day: number;
      section_coverage_pct: number;
      max_concurrent: number;
      max_bytes_per_day: number;
    }>();

  if (!row) {
    return { distinctItemsPerDay: 10, sectionCoveragePct: 5, maxConcurrent: 1, maxBytesPerDay: 50 * 1024 * 1024 };
  }

  return {
    distinctItemsPerDay: row.distinct_items_per_day,
    sectionCoveragePct: row.section_coverage_pct,
    maxConcurrent: row.max_concurrent,
    maxBytesPerDay: row.max_bytes_per_day,
  };
}

async function reserveQuota(
  c: { env: AppEnv["Bindings"] },
  userId: string,
  policy: QuotaPolicy,
  request: { itemId: string; sectionId: string; bytes: number; sectionTotal: number },
): Promise<QuotaDecision> {
  const stub = c.env.QUOTA.get(c.env.QUOTA.idFromName(userId));
  const response = await stub.fetch("https://quota/reserve", {
    method: "POST",
    body: JSON.stringify({
      op: "reserve",
      day: new Date().toISOString().slice(0, 10),
      policy,
      request,
    }),
  });
  return (await response.json()) as QuotaDecision;
}

async function releaseQuota(c: { env: AppEnv["Bindings"] }, userId: string): Promise<void> {
  const stub = c.env.QUOTA.get(c.env.QUOTA.idFromName(userId));
  await stub.fetch("https://quota/release", {
    method: "POST",
    body: JSON.stringify({ op: "release", day: new Date().toISOString().slice(0, 10) }),
  });
}

async function logAccess(
  db: D1Database,
  event: {
    userId: string;
    itemId: string;
    action: "view" | "denied";
    bytes: number;
    sid: string;
    ip: string | null;
  },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO access_events (user_id, item_id, action, bytes, sid, ip, ts) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(event.userId, event.itemId, event.action, event.bytes, event.sid, event.ip, Date.now())
    .run();
}

// Denials are the bulk-extraction signal: a burst means the account is probing
// the library, so it gets suspended before it reaches the quota ceiling again.
async function recordDenial(
  db: D1Database,
  userId: string,
  itemId: string,
  sid: string,
  ip: string | null,
): Promise<void> {
  await logAccess(db, { userId, itemId, action: "denied", bytes: 0, sid, ip });

  const since = Date.now() - 24 * 60 * 60 * 1000;
  const counted = await db
    .prepare("SELECT COUNT(*) AS n FROM access_events WHERE user_id = ? AND action = 'denied' AND ts > ?")
    .bind(userId, since)
    .first<{ n: number }>();

  if ((counted?.n ?? 0) < ABUSE_DENIALS_PER_DAY) return;

  await db
    .prepare("UPDATE \"user\" SET banned = 1, \"banReason\" = 'bulk_extraction_suspected', \"banExpires\" = NULL WHERE id = ?")
    .bind(userId)
    .run();
  await db.prepare('DELETE FROM "session" WHERE "userId" = ?').bind(userId).run();
  await db
    .prepare(
      "INSERT INTO security_alerts (user_id, rule, severity, evidence, status, ts) VALUES (?, 'bulk_extraction_suspected', 'critical', ?, 'open', ?)",
    )
    .bind(userId, `${counted?.n ?? 0} denials in 24h`, Date.now())
    .run();
}

async function flagHoneytoken(db: D1Database, userId: string, itemId: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO security_alerts (user_id, rule, severity, evidence, status, ts) VALUES (?, 'honeytoken_access', 'critical', ?, 'open', ?)",
    )
    .bind(userId, `item ${itemId}`, Date.now())
    .run();
  await db
    .prepare("UPDATE \"user\" SET banned = 1, \"banReason\" = 'honeytoken', \"banExpires\" = NULL WHERE id = ?")
    .bind(userId)
    .run();
  await db.prepare('DELETE FROM "session" WHERE "userId" = ?').bind(userId).run();
}

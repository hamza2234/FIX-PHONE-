import { Hono } from "hono";
import type { AppEnv } from "../env";
import {
  MIN_QUERY,
  compatBrandName,
  compatScore,
  searchCompatRows,
  type CompatRow,
} from "../lib/compat-search";
import { bumpBudget } from "../lib/request-budget";
import { allowedSections, inScope, scopeKey } from "../lib/plan-scope";
import { meterCatalog } from "../middleware/meter-catalog";
import { requireAuth } from "../middleware/require-auth";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
// The snapshot hands over the whole compat library in one response, so it is
// metered like a media view: one person syncs a phone a few times a day, not
// forty times.
const SNAPSHOTS_PER_DAY = 4;

export const catalogRoutes = new Hono<AppEnv>();

// The three list endpoints are the ones the phone opens on every tap, and their
// answers are catalogue-wide (not per user). A short per-isolate memo removes the
// D1 round trip from a repeated visit; admin edits show up within half a minute.
const LIST_MS = 30_000;
const lists = new Map<string, { at: number; body: unknown }>();
function memoList<T>(key: string, build: () => Promise<T>): Promise<T> {
  const hit = lists.get(key);
  if (hit && Date.now() - hit.at < LIST_MS) return Promise.resolve(hit.body as T);
  return build().then((body) => {
    lists.set(key, { at: Date.now(), body });
    if (lists.size > 200) lists.clear();
    return body;
  });
}

catalogRoutes.use("*", requireAuth, meterCatalog);

catalogRoutes.get("/catalog/sections", async (c) => {
  const body = await memoList("sections", async () => {
    const { results } = await c.env.DB.prepare(
      `SELECT id, parent_id, title, sort,
              (SELECT COUNT(*) FROM items i WHERE i.section_id = sections.id) AS files
         FROM sections ORDER BY sort, title`,
    ).all();
    return { sections: results ?? [] };
  });
  return c.json(body);
});

catalogRoutes.get("/catalog/models", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const brand = (c.req.query("brand") ?? "").trim().toLowerCase();
  const limit = clampLimit(c.req.query("limit"));

  const { results } = await c.env.DB.prepare(
    `SELECT id, brand, model, released_year
       FROM device_models
      WHERE (? = '' OR lower(brand) = ?)
        AND (? = '' OR lower(model) LIKE '%' || ? || '%' OR lower(aliases) LIKE '%' || ? || '%')
      ORDER BY brand, model
      LIMIT ?`,
  )
    .bind(brand, brand, q, q, q, limit)
    .all();
  return c.json({ models: results ?? [] });
});

catalogRoutes.get("/catalog/parts", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const category = (c.req.query("category") ?? "").trim().toLowerCase();
  const limit = clampLimit(c.req.query("limit"));

  const { results } = await c.env.DB.prepare(
    `SELECT id, category, name, sku
       FROM parts
      WHERE (? = '' OR lower(category) = ?)
        AND (? = '' OR lower(name) LIKE '%' || ? || '%')
      ORDER BY category, name
      LIMIT ?`,
  )
    .bind(category, category, q, q, limit)
    .all();
  return c.json({ parts: results ?? [] });
});

catalogRoutes.get("/catalog/compatibility", async (c) => {
  const partId = (c.req.query("partId") ?? "").trim();
  const modelId = (c.req.query("modelId") ?? "").trim();
  if (!partId && !modelId) return c.json({ error: "part_or_model_required" }, 400);

  const { results } = await c.env.DB.prepare(
    `SELECT c.part_id, c.model_id, c.fit, c.note,
            p.name AS part_name, p.category,
            m.brand, m.model
       FROM compatibilities c
       JOIN parts p ON p.id = c.part_id
       JOIN device_models m ON m.id = c.model_id
      WHERE (? = '' OR c.part_id = ?)
        AND (? = '' OR c.model_id = ?)
      ORDER BY m.brand, m.model
      LIMIT ?`,
  )
    .bind(partId, partId, modelId, modelId, MAX_LIMIT)
    .all();
  return c.json({ compatibility: results ?? [] });
});

catalogRoutes.get("/library/devices", async (c) => {
  const user = c.get("user");
  const sectionId = (c.req.query("sectionId") ?? "").trim();
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const scope = await allowedSections(c.env.DB, user.id, user.role);
  if (sectionId && !inScope(scope, sectionId)) return c.json({ error: "section_not_in_plan" }, 403);
  if (scope !== "all" && !scope.length) return c.json({ devices: [] });

  const body = await memoList(`devices:${scopeKey(scope)}:${sectionId}:${q}`, async () => {
    const { results } = await c.env.DB.prepare(
      `SELECT device, COUNT(*) AS files
         FROM items
        WHERE section_id = ?
          AND device IS NOT NULL
          AND (? = '' OR lower(device) LIKE '%' || ? || '%')
        GROUP BY device
        ORDER BY device`,
    )
      .bind(sectionId, q, q)
      .all();
    return { devices: results ?? [] };
  });
  return c.json(body);
});

catalogRoutes.get("/library/items", async (c) => {
  const user = c.get("user");
  const sectionId = (c.req.query("sectionId") ?? "").trim();
  const device = (c.req.query("device") ?? "").trim().slice(0, 80);
  const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 80);
  const limit = clampLimit(c.req.query("limit"));
  // An empty filter is a request for the whole index: that is the one thing the
  // phone never needs, so it is refused before any row is read.
  if (!sectionId && !device && !q) return c.json({ error: "filter_required" }, 400);

  const scope = await allowedSections(c.env.DB, user.id, user.role);
  if (sectionId && !inScope(scope, sectionId)) return c.json({ error: "section_not_in_plan" }, 403);
  if (scope !== "all" && !scope.length) return c.json({ items: [] });

  const body = await memoList(`items:${scopeKey(scope)}:${sectionId}:${device}:${q}:${limit}`, async () => {
    const bound = scope === "all" ? null : scope;
    const scopeSql = bound ? `AND section_id IN (${bound.map(() => "?").join(",")})` : "";
    const { results } = await c.env.DB.prepare(
      `SELECT id, section_id, title, mime, bytes, chunks, sensitivity, device
         FROM items
        WHERE (? = '' OR section_id = ?)
          AND (? = '' OR device = ?)
          AND (? = '' OR lower(title) LIKE '%' || ? || '%')
          ${scopeSql}
        ORDER BY title
        LIMIT ?`,
    )
      .bind(sectionId, sectionId, device, device, q, q, ...(bound ?? []), limit)
      .all<{ id: string }>();
    // Names are the index itself: a page of them is charged like a big read.
    const rows = results ?? [];
    c.executionCtx.waitUntil(
      bumpBudget(c.env.DB, user.id, Math.ceil(rows.length / 20)).catch(() => null),
    );
    return { items: rows };
  });
  return c.json(body);
});

catalogRoutes.get("/catalog/compat", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const category = (c.req.query("category") ?? "").trim().toLowerCase();
  const limit = clampLimit(c.req.query("limit"));

  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.category, p.name, p.sku,
            (SELECT COUNT(*) FROM compatibilities c WHERE c.part_id = p.id) AS model_count,
            (SELECT json_group_array(json_object('id', x.id, 'brand', x.brand, 'model', x.model))
               FROM (SELECT m.id, m.brand, m.model
                       FROM compatibilities c2 JOIN device_models m ON m.id = c2.model_id
                      WHERE c2.part_id = p.id
                      ORDER BY m.brand, m.model LIMIT 8) x) AS models
       FROM parts p
      WHERE (? = '' OR lower(p.category) = ?)
        AND (? = '' OR lower(p.name) LIKE '%' || ? || '%' OR lower(p.sku) LIKE '%' || ? || '%')
      ORDER BY model_count DESC, p.name
      LIMIT ?`,
  )
    .bind(category, category, q, q, q, limit)
    .all();
  return c.json({ parts: results ?? [] });
});

catalogRoutes.get("/catalog/compat/brands", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT m.brand AS brand,
            COUNT(DISTINCT m.id) AS models,
            COUNT(DISTINCT c.part_id) AS parts
       FROM device_models m
       LEFT JOIN compatibilities c ON c.model_id = m.id
      GROUP BY m.brand
      ORDER BY models DESC, m.brand`,
  ).all();
  return c.json({ brands: results ?? [] });
});

catalogRoutes.get("/catalog/compat/devices", async (c) => {
  const brand = (c.req.query("brand") ?? "").trim().toLowerCase();
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const limit = clampLimit(c.req.query("limit"));

  const { results } = await c.env.DB.prepare(
    `SELECT m.id, m.brand, m.model, COUNT(c.part_id) AS parts
       FROM device_models m
       LEFT JOIN compatibilities c ON c.model_id = m.id
      WHERE (? = '' OR lower(m.brand) = ?)
        AND (? = '' OR lower(m.model) LIKE '%' || ? || '%')
      GROUP BY m.id, m.brand, m.model
      ORDER BY (lower(m.model) = ?) DESC, length(m.model), m.model
      LIMIT ?`,
  )
    .bind(brand, brand, q, q, q, limit)
    .all();
  return c.json({ devices: results ?? [] });
});

catalogRoutes.get("/catalog/compat/device", async (c) => {
  const id = (c.req.query("id") ?? "").trim();
  if (!id) return c.json({ error: "id_required" }, 400);

  const model = await c.env.DB.prepare(
    `SELECT id, brand, model FROM device_models WHERE id = ?`,
  )
    .bind(id)
    .first<{ id: string; brand: string; model: string }>();
  if (!model) return c.json({ error: "not_found" }, 404);

  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.category, p.name, p.sku,
            (SELECT json_group_array(json_object('brand', y.brand, 'model', y.model, 'fit', y.fit))
               FROM (SELECT m2.brand, m2.model, c2.fit
                       FROM compatibilities c2 JOIN device_models m2 ON m2.id = c2.model_id
                      WHERE c2.part_id = p.id AND m2.id <> ?
                      ORDER BY m2.brand, m2.model) y) AS others
       FROM compatibilities c JOIN parts p ON p.id = c.part_id
      WHERE c.model_id = ?
      ORDER BY p.category, p.name`,
  )
    .bind(id, id)
    .all();
  return c.json({ model, parts: results ?? [] });
});

catalogRoutes.get("/catalog/compat/types", async (c) => {
  const brand = (c.req.query("brand") ?? "").trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    `SELECT upper(p.category) AS category,
            COUNT(DISTINCT p.id) AS parts,
            COUNT(DISTINCT m.id) AS models
       FROM parts p
       JOIN compatibilities c ON c.part_id = p.id
       JOIN device_models m ON m.id = c.model_id
      WHERE (? = '' OR lower(m.brand) = ?)
      GROUP BY upper(p.category)
      ORDER BY parts DESC`,
  )
    .bind(brand, brand)
    .all<{ category: string; parts: number; models: number }>();
  return c.json({ types: results ?? [] });
});

interface PartRow {
  id: string;
  category: string;
  name: string;
  sku: string | null;
  model_count: number;
  matched: number;
}

catalogRoutes.get("/catalog/compat/rows", async (c) => {
  // One row per part; every row carries the full list of models that fit it.
  const brand = (c.req.query("brand") ?? "").trim().toLowerCase();
  const category = (c.req.query("category") ?? "").trim().toUpperCase();
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const limit = clampLimit(c.req.query("limit"));
  const like = `%${q}%`;

  const parts = await c.env.DB.prepare(
    `SELECT p.id, p.category, p.name, p.sku,
            COUNT(DISTINCT c.model_id) AS model_count,
            SUM(CASE WHEN lower(m.model) LIKE ?1 THEN 1 ELSE 0 END) AS matched
       FROM parts p
       JOIN compatibilities c ON c.part_id = p.id
       JOIN device_models m ON m.id = c.model_id
      WHERE (?2 = '' OR lower(m.brand) = ?2)
        AND (?3 = '' OR upper(p.category) = ?3)
      GROUP BY p.id
     HAVING (?4 = '' OR matched > 0)
      ORDER BY matched DESC, model_count DESC, p.name
      LIMIT ?5`,
  )
    .bind(like, brand, category, q, limit)
    .all<PartRow>();

  const rows = parts.results ?? [];
  if (!rows.length) return c.json({ rows: [] });

  const placeholders = rows.map((_, i) => `?${i + 2}`).join(",");
  const models = await c.env.DB.prepare(
    `SELECT c.part_id AS partId, m.id, m.brand, m.model,
            CASE WHEN lower(m.model) LIKE ?1 THEN 1 ELSE 0 END AS hit
       FROM compatibilities c
       JOIN device_models m ON m.id = c.model_id
      WHERE c.part_id IN (${placeholders})
      ORDER BY hit DESC, m.brand, m.model`,
  )
    .bind(like, ...rows.map((r) => r.id))
    .all<{ partId: string; id: string; brand: string; model: string; hit: number }>();

  const byPart = new Map<string, { id: string; brand: string; model: string; hit: number }[]>();
  for (const m of models.results ?? []) {
    const list = byPart.get(m.partId) ?? [];
    list.push({ id: m.id, brand: m.brand, model: m.model, hit: m.hit });
    byPart.set(m.partId, list);
  }

  return c.json({
    rows: rows.map((r) => ({
      id: r.id,
      category: r.category,
      name: r.name,
      sku: r.sku,
      modelCount: r.model_count,
      matched: r.matched,
      models: byPart.get(r.id) ?? [],
    })),
  });
});

const MODEL_TYPES = ["lcd", "battery", "ic", "flex", "cover"] as const;

/** COUNT(*) of one bucket inside compat_model_docs.data. */
const bucketCount = (kind: string) => `(SELECT COUNT(*) FROM json_each(data, '$.${kind}'))`;

/** Model search/list across the full per-model part catalog (1,634 models). */
catalogRoutes.get("/catalog/compat/models", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const asked = Number(c.req.query("limit") ?? "");
  const limit = Number.isFinite(asked) && asked > 0 ? Math.min(Math.floor(asked), 800) : 800;
  const type = (c.req.query("type") ?? "").trim().toLowerCase();
  if (type && !MODEL_TYPES.includes(type as (typeof MODEL_TYPES)[number])) {
    return c.json({ error: "bad_type" }, 400);
  }

  const brandKey = (c.req.query("brand") ?? "").trim().toLowerCase();
  if (q.length < 2 && !brandKey) return c.json({ total: 0, models: [] });
  const scoped = brandKey ? await resolveBrand(c.env.DB, brandKey) : null;
  if (brandKey && !scoped) return c.json({ error: "brand_unknown" }, 404);
  const virtual = scoped && scoped.brand.kind === "virtual" ? scoped.brand.keyword.toLowerCase() : "";
  const brandSql = scoped
    ? " AND REPLACE(UPPER(brand), '_', '') = REPLACE(UPPER(?), '_', '')" + (virtual ? " AND search_text LIKE ?" : "")
    : "";
  const brandBinds = scoped ? [scoped.baseKey, ...(virtual ? [`%${virtual}%`] : [])] : [];
  const typeSql = type ? ` AND ${bucketCount(type)} > 0` : "";

  const { results } = await c.env.DB.prepare(
    `SELECT id, brand, model,
            ${MODEL_TYPES.map((k) => `${bucketCount(k)} AS ${k}`).join(", ")},
            ${MODEL_TYPES.map(bucketCount).join(" + ")} AS parts
       FROM compat_model_docs
      WHERE search_text LIKE '%' || ? || '%'${brandSql}${typeSql}
      LIMIT 600`,
  )
    .bind(q, ...brandBinds)
    .all<{ id: string; brand: string; model: string; parts: number } & Record<string, number>>();

  // The mirror holds duplicates ("Redmi 9A" and "Xiaomi Redmi 9A"); keep the
  // richest doc per normalised name so one phone shows up once.
  type ModelHit = { id: string; brand: string; model: string; parts: number } & Record<string, number>;
  const best = new Map<string, ModelHit>();
  for (const row of (results ?? []) as ModelHit[]) {
    const key = dedupeKey(row.brand, row.model);
    const current = best.get(key);
    if (!current || row.parts > current.parts || (row.parts === current.parts && row.model.length < current.model.length)) {
      best.set(key, row);
    }
  }
  const rowModels = scoped && q.length < 2 ? await rowOnlyModels(c.env.DB, scoped, type) : [];
  type RowModel = { id: string; brand: string; model: string; parts: number; rows: number; counts: Record<string, number> };
  const models = [...best.values(), ...rowModels]
    .sort(
      q.length >= 2
        ? (a, b) => b.parts - a.parts || a.model.length - b.model.length || a.model.localeCompare(b.model)
        : (a, b) => a.model.localeCompare(b.model),
    )
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      brand: r.brand,
      model: r.model,
      parts: r.parts,
      rows: (r as RowModel).rows ?? 0,
      counts:
        (r as RowModel).counts ??
        {
          lcd: Number((r as ModelHit).lcd ?? 0),
          battery: Number((r as ModelHit).battery ?? 0),
          ic: Number((r as ModelHit).ic ?? 0),
          flex: Number((r as ModelHit).flex ?? 0),
          cover: Number((r as ModelHit).cover ?? 0),
        },
    }));
  return c.json({ total: models.length, models });
});

/** Row types use a different vocabulary than the model docs. */
const ROW_TYPE_BUCKET: Record<string, string> = {
  SCREEN: "lcd",
  LCD: "lcd",
  GLASS: "lcd",
  BATTERY: "battery",
  IC: "ic",
  FLEX: "flex",
  COVER: "cover",
  INCASSABLE: "cover",
};

/**
 * Phones that only the part rows know (Infinix Smart 9 for one). A row name is
 * claimed by a brand when it carries the brand word or opens with a series the
 * brand's docs already use ("smart 9" belongs to Infinix, "hot 30i" does not
 * belong to Itel just because an itel row mentions it).
 */
type RowModelHit = { model: string; rows: number; types: Set<string> };

/**
 * Phones that only the part rows know, filed under a brand. A row name is
 * claimed by the brand whose word it carries ("itel a05s") or, when it carries
 * none, by the single brand that uses its series word ("smart 9" → Infinix).
 * Rows mix brands, so the name decides, never the row it sits in.
 */
async function rowOnlyIndex(db: D1Database, brands: BrandRow[]): Promise<Map<string, Map<string, RowModelHit>>> {
  const { results: docs } = await db
    .prepare(`SELECT brand, model FROM compat_model_docs LIMIT 4000`)
    .all<{ brand: string; model: string }>();

  const allWords = new Set<string>();
  for (const b of brands) {
    allWords.add(b.key.replace(/_/g, " "));
    if (b.keyword) allWords.add(b.keyword.toLowerCase());
    for (const part of String(b.label ?? "").toLowerCase().split(/\s+/)) if (part) allWords.add(part);
  }

  // Doc brands are spelled their own way ("ONEPLUS"), the table keys differ.
  const brandKeyOf = new Map<string, string>();
  for (const b of brands) {
    if (b.kind !== "base") continue;
    brandKeyOf.set(normModel(b.label), b.key);
    brandKeyOf.set(normModel(b.key.replace(/_/g, " ")), b.key);
  }

  const seriesBrands = new Map<string, Set<string>>();
  const known = new Set<string>();
  for (const doc of docs ?? []) {
    const name = normModel(doc.model);
    const key = brandKeyOf.get(normModel(doc.brand ?? ""));
    // The model list drops the brand word ("Xiaomi Redmi 9A" = "Redmi 9A"); a row
    // name that repeats a doc must collapse the same way.
    known.add(dedupeKey(key ?? normModel(doc.brand ?? ""), doc.model));
    const tokens = name.split(" ");
    if (tokens[0] && allWords.has(tokens[0])) tokens.shift();
    const word = tokens[0] ?? "";
    if (word.length < 3 || !key) continue;
    const set = seriesBrands.get(word) ?? new Set<string>();
    set.add(key);
    seriesBrands.set(word, set);
  }

  const ownWords = new Map<string, Set<string>>();
  for (const b of brands) {
    const set = ownWords.get(b.key) ?? new Set<string>();
    set.add(b.key.replace(/_/g, " "));
    if (b.keyword) set.add(b.keyword.toLowerCase());
    for (const part of String(b.label ?? "").toLowerCase().split(/\s+/)) if (part) set.add(part);
    ownWords.set(b.key, set);
  }
  // A base brand also answers to its sub-brands' words (Xiaomi to Redmi/Poco, Vivo to
  // iQOO) — by group, or because the sub-brand reads the same catalogue file.
  for (const b of brands) {
    if (b.kind !== "base") continue;
    for (const sub of brands) {
      if (sub.key === b.key) continue;
      const sameGroup = !!b.group_key && sub.group_key === b.group_key;
      const sameFile = sub.brand_file === b.brand_file;
      if (!sameGroup && !sameFile) continue;
      const subWords = ownWords.get(sub.key);
      if (subWords) for (const w of subWords) ownWords.get(b.key)?.add(w);
    }
  }

  const junk = (name: string) =>
    name.length < 5 || /^(model:|\(|\d)/.test(name) || /[a-z0-9]{14,}/.test(name) || !/[a-z]/.test(name);

  const index = new Map<string, Map<string, RowModelHit>>();
  const { results: rows } = await db
    .prepare(`SELECT type, models FROM compat_rows LIMIT 4000`)
    .all<{ type: string; models: string }>();

  for (const row of rows ?? []) {
    for (const raw of safeJson<string[]>(row.models, [])) {
      const name = normModel(raw);
      if (!name || junk(name) || known.has(dedupeKey("", name))) continue;
      const claimed: string[] = [];
      for (const b of brands) {
        if (b.kind !== "base") continue;
        const words = ownWords.get(b.key);
        if (words && [...words].some((w) => name === w || name.startsWith(w + " "))) claimed.push(b.key);
      }
      if (!claimed.length) {
        const holders = seriesBrands.get(name.split(" ")[0] ?? "");
        if (holders && holders.size === 1) for (const brand of holders) claimed.push(brand);
      }
      // Sub-brands (iQOO, Tecno, Poco) file their own names too, so their screen is
      // not empty while the parent owns everything.
      for (const b of brands) {
        if (b.kind !== "virtual" || !b.keyword) continue;
        const word = b.keyword.toLowerCase();
        if (name.includes(word) && !claimed.includes(b.key)) claimed.push(b.key);
      }
      for (const key of claimed) {
        const target = index.get(key) ?? new Map<string, RowModelHit>();
        const hit = target.get(dedupeKey("", name)) ?? { model: titleModel(raw), rows: 0, types: new Set<string>() };
        hit.rows += 1;
        hit.types.add(String(row.type ?? "").toUpperCase());
        target.set(dedupeKey("", name), hit);
        index.set(key, target);
      }
    }
  }
  return index;
}

async function rowOnlyModels(
  db: D1Database,
  scoped: { brand: BrandRow; baseKey: string; brands: BrandRow[] },
  type: string,
): Promise<{ id: string; brand: string; model: string; parts: number; rows: number; counts: Record<string, number> }[]> {
  const index = await rowOnlyIndex(db, scoped.brands);
  const mine = index.get(scoped.brand.key) ?? new Map<string, RowModelHit>();
  const bucket = type ? type.toLowerCase() : "";
  return [...mine.values()]
    .filter((hit) => !bucket || [...hit.types].some((t) => ROW_TYPE_BUCKET[t] === bucket))
    .map((hit) => {
      const counts = { lcd: 0, battery: 0, ic: 0, flex: 0, cover: 0 } as Record<string, number>;
      for (const t of hit.types) {
        const slot = ROW_TYPE_BUCKET[t];
        if (slot) counts[slot] = (counts[slot] ?? 0) + 1;
      }
      return {
        id: "",
        brand: scoped.baseKey.toUpperCase(),
        model: hit.model,
        parts: hit.types.size,
        rows: hit.rows,
        counts,
      };
    });
}

/** How many models of one brand carry each kind of part — the type tabs. */
catalogRoutes.get("/catalog/compat/model-types", async (c) => {
  const brandKey = (c.req.query("brand") ?? "").trim().toLowerCase();
  const scoped = brandKey ? await resolveBrand(c.env.DB, brandKey) : null;
  if (brandKey && !scoped) return c.json({ error: "brand_unknown" }, 404);
  const virtual = scoped && scoped.brand.kind === "virtual" ? scoped.brand.keyword.toLowerCase() : "";
  const where = scoped ? "WHERE REPLACE(UPPER(brand), '_', '') = REPLACE(UPPER(?), '_', '')" + (virtual ? " AND search_text LIKE ?" : "") : "";
  const binds = scoped ? [scoped.baseKey, ...(virtual ? [`%${virtual}%`] : [])] : [];

  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS models, ${MODEL_TYPES.map(
      (k) => `SUM(CASE WHEN ${bucketCount(k)} > 0 THEN 1 ELSE 0 END) AS ${k}`,
    ).join(", ")}
       FROM compat_model_docs ${where}`,
  )
    .bind(...binds)
    .first<{ models: number } & Record<string, number>>();

  const types = MODEL_TYPES.map((k) => ({ type: k.toUpperCase(), models: Number(row?.[k] ?? 0) }))
    .filter((t) => t.models > 0);
  return c.json({ brand: brandKey, total: Number(row?.models ?? 0), types });
});

/** "XIAOMI / Xiaomi Redmi 9A" → "redmi 9a", so brand-prefixed twins collapse. */
function dedupeKey(brand: string, model: string): string {
  let key = model.toLowerCase().replace(/\s+/g, " ").trim();
  const b = brand.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (b && key.replace(/[^a-z0-9]/g, "").startsWith(b)) {
    const stripped = key.replace(new RegExp("^" + b + "[\\s-]*", "i"), "").trim();
    if (stripped) key = stripped;
  }
  return key.replace(/[^a-z0-9]/g, "");
}

interface RawPart {
  title?: string;
  panel?: string;
  extra?: string;
  compat?: { brand?: string; model?: string; image?: string }[];
}

const PART_KINDS = ["lcd", "battery", "ic", "flex", "cover"] as const;

/** Every part of one model with the complete list of phones it also fits. */
/** Lower-cased, single-spaced, zero-width stripped — how the app compares names. */
function normModel(raw: string): string {
  return raw.replace(/\u200b/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Row names arrive shouting or lowercase; the list reads better title-cased. */
function titleModel(raw: string): string {
  return raw
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|[\s\-/])([a-z])/g, (_all, lead: string, ch: string) => lead + ch.toUpperCase());
}

function tokensOf(q: string): string[] {
  return normModel(q).split(" ").filter(Boolean);
}

type CompatCard = {
  /** Owner editing needs the row itself, not just its models. */
  id?: string;
  brand?: string;
  kind: string;
  title: string;
  extra: string;
  models: { brand: string; model: string; image: string }[];
  variants: number;
  source?: string;
  model?: string;
  /** 0-100 relevance to the typed query; the phone that earned it. */
  score?: number;
  hit?: string;
  /** Brand of the model doc, so the brand word can be dropped before scoring. */
  owner?: string;
};

/**
 * The source ships one row per physical part, so a screen shared by 11 parts
 * arrives as 11 identical phone lists. Keep one card per distinct list and state
 * how many parts carry it: the phones shown are exactly the phones stored.
 */
function dedupeCards(cards: CompatCard[]): CompatCard[] {
  const seen = new Map<string, CompatCard>();
  for (const card of cards) {
    const key = [
      card.kind,
      card.models.map((m) => dedupeKey(m.brand, m.model)).sort().join("|"),
    ].join("::");
    const hit = seen.get(key);
    if (hit) hit.variants += card.variants;
    else seen.set(key, { ...card, models: [...card.models] });
  }
  return [...seen.values()];
}

/** Files of one phone: the library buckets them per model folder in the object key. */
function itemFolder(key: string): string {
  const parts = key.split("/");
  return parts.length > 2 ? (parts[parts.length - 2] ?? "") : "";
}
function itemTitle(key: string): string {
  const base = key.split("/").pop() ?? key;
  return base.replace(/\.[a-z0-9]+$/i, "");
}
function folderScore(folder: string, wanted: string): number {
  const f = normModel(folder).replace(/\s*\([^)]*\)\s*/g, " ").trim();
  if (!wanted) return 50;
  if (f === wanted) return 0;
  if (f.startsWith(wanted)) return 1;
  if (f.includes(wanted)) return 2;
  return 3;
}

/** Screens first, then the rest: the app opens on screens and users expect them on top. */
const TYPE_ORDER = ["LCD", "SCREEN", "GLASS", "TOUCH", "INCASSABLE", "BATTERY", "IC", "FLEX", "COVER"];
function typeRank(kind: string): number {
  const i = TYPE_ORDER.indexOf(String(kind ?? "").toUpperCase());
  return i < 0 ? TYPE_ORDER.length : i;
}

/** compatScore: 0 = exact phrase at the start, 6 = letters scattered in the name. */
function scorePercent(score: number): number {
  if (!Number.isFinite(score) || score >= 99) return 0;
  return Math.max(40, Math.min(100, Math.round(100 - Math.max(0, score) * 7)));
}

/** "Tecno Camon 15" and "camon 15" must score the same: drop the brand word. */
function withoutBrand(brand: string, model: string): string {
  const flatBrand = compatBrandName(brand).replace(/[^a-z0-9]/g, "");
  const name = normModel(model);
  if (!flatBrand) return name;
  const cut = name.replace(new RegExp("^" + flatBrand + "[\\s_-]*"), "").trim();
  return cut || name;
}

function rankCards(cards: CompatCard[], query: string, preferBrand = ""): CompatCard[] {
  const scored = cards.map((card, i) => {
    let best = 99;
    let hit = "";
    const consider = (brand: string, model: string) => {
      const s = Math.min(compatScore(model, query), compatScore(withoutBrand(brand, model), query));
      if (s < best) {
        best = s;
        hit = model;
      }
    };
    for (const m of card.models) consider(m.brand, m.model);
    if (card.model) consider(card.owner ?? "", card.model);
    if (card.title) {
      // A part code ("BL-49FX") is a weaker signal than the phone the user typed.
      const s = compatScore(card.title, query) + 1;
      if (s < best) {
        best = s;
        if (!hit) hit = card.title;
      }
    }
    // Among equal hits the brand the user is standing in wins: a row filed under
    // itel still lists Infinix phones, but the Infinix rows read first.
    const own = preferBrand && (card.brand || card.owner || "") === preferBrand ? 0 : 1;
    return { card: { ...card, score: scorePercent(best), hit }, best, own, i };
  });
  scored.sort(
    (a, b) =>
      a.best - b.best || a.own - b.own || typeRank(a.card.kind) - typeRank(b.card.kind) || a.i - b.i,
  );
  return scored.map((x) => x.card);
}

/**
 * The brand a phone name starts with, so pages opened without a doc still know
 * which word to drop ("Infinix Smart 7" -> "smart 7").
 */
async function brandForName(db: D1Database, name: string): Promise<string> {
  const flat = normModel(name).replace(/[^a-z0-9\u0600-\u06ff]/g, "");
  if (!flat) return "";
  const { results } = await db
    .prepare("SELECT key, label, members FROM compat_brands")
    .all<{ key: string; label: string; members: string }>();
  for (const row of results ?? []) {
    for (const word of [row.key, row.label, ...safeJson<string[]>(row.members, [])]) {
      const flatWord = compatBrandName(word).replace(/[^a-z0-9\u0600-\u06ff]/g, "");
      if (flatWord && flat.startsWith(flatWord)) return word;
    }
  }
  return "";
}

/**
 * Every part row that lists this phone, with the full phone list. A row names the
 * phone its own way ("smart 7" for the Infinix "Infinix Smart 7") and may belong
 * to another brand, so the comparison drops the brand word on both sides.
 */
async function rowsForModel(
  db: D1Database,
  model: string,
  brand = "",
): Promise<CompatCard[]> {
  // The page may be opened by a name with no doc behind it, so both spellings count:
  // the name as written and the name with the brand word removed.
  const wanted = new Set([
    dedupeKey(brand, normModel(model)),
    dedupeKey("", withoutBrand(brand, model)),
  ]);
  const { results } = await db
    .prepare(
      `SELECT id, brand, type, sub, models FROM compat_rows WHERE LOWER(models) LIKE ?
        ORDER BY sort, id`,
    )
    .bind(`%${withoutBrand(brand, model)}%`)
    .all<{ id: string; brand: string; type: string; sub: string; models: string }>();
  const same = (rowBrand: string, phone: string) =>
    wanted.has(dedupeKey(rowBrand, normModel(phone))) || wanted.has(dedupeKey("", normModel(phone)));
  return (results ?? [])
    .filter((row) => safeJson<string[]>(row.models, []).some((m) => same(row.brand ?? "", m)))
    .map<CompatCard>((row) => ({
      kind: row.type,
      brand: row.brand,
      title: row.sub ?? "",
      extra: "",
      variants: 1,
      models: safeJson<string[]>(row.models, []).map((m) => ({
        brand: row.brand,
        model: m,
        image: "",
      })),
    }));
}

/**
 * The schematics of one phone. The library stores them as
 * "<section>/<MODEL FOLDER>/<kind>/<file>", so the model folder is the bucket —
 * never the "HARDWARE SOLUTION" step right above the file.
 */
catalogRoutes.get("/catalog/compat/files", async (c) => {
  const model = (c.req.query("model") ?? "").trim();
  if (model.length < 2) return c.json({ total: 0, files: [] });
  const brandKey = (c.req.query("brand") ?? "").trim().toLowerCase();
  const scoped = brandKey ? await resolveBrand(c.env.DB, brandKey) : null;

  const clean = (value: string) =>
    normModel(value).replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();

  const { results: brandRows } = await c.env.DB.prepare(
    "SELECT DISTINCT keyword, label FROM compat_brands",
  ).all<{ keyword: string; label: string }>();
  const brandWords = new Set<string>();
  for (const row of brandRows ?? []) {
    brandWords.add(clean(row.keyword ?? ""));
    brandWords.add(clean(row.label ?? ""));
  }
  if (scoped) {
    brandWords.add(clean(compatBrandName(scoped.brand.key)));
    brandWords.add(clean(scoped.brand.label));
  }

  // The folder never repeats the brand: "SMART 7 (INDIA)", not "INFINIX SMART 7".
  const tokens = clean(model).split(" ").filter(Boolean);
  while (tokens.length > 1 && brandWords.has(tokens[0] ?? "")) tokens.shift();
  const wanted = tokens.join(" ");
  if (wanted.length < 2) return c.json({ total: 0, files: [] });

  // Long enough to be specific: two words, or one word that carries a number.
  const specific = (value: string) => {
    const words = value.split(" ").filter(Boolean);
    if (words.length >= 2) return value.length >= 4;
    // "a15"/"y21" carry a number and are scoped to one brand, so three letters suffice.
    if (/[0-9]/.test(value)) return value.length >= 3;
    return value.length >= 5;
  };
  const candidates = [wanted, tokens.slice(1).join(" ")]
    .filter((value, i, all) => specific(value) && all.indexOf(value) === i)
    .map((value) => value.toUpperCase().replace(/[%_]/g, ""));
  if (!candidates.length) return c.json({ total: 0, files: [] });

  const conds = ["(" + candidates.map(() => "UPPER(r2_key) LIKE ?").join(" OR ") + ")"];
  const binds: unknown[] = candidates.map((value) => `%${value}%`);
  if (scoped) {
    conds.push("section_id = ?");
    binds.push(scoped.brand.key);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT id, r2_key, mime, bytes FROM items WHERE ${conds.join(" AND ")} ORDER BY r2_key LIMIT 600`,
  )
    .bind(...binds)
    .all<{ id: string; r2_key: string; mime: string; bytes: number }>();

  const bucketOf = (key: string): string => {
    const parts = key.split("/");
    // <section>/<MODEL>/<kind>/<file> or <group>/<section>/<MODEL>/<kind>/<file>
    const folder = parts.length >= 4 ? parts[parts.length - 3] ?? "" : parts[parts.length - 2] ?? "";
    return clean(folder);
  };
  // "SM-A15 5G A156E" is the same phone as "Galaxy A15": the number token decides,
  // the marketing word ("galaxy", "note") is optional.
  const bucketScore = (bucket: string): number => {
    const words = bucket.split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean);
    const withDigit = tokens.filter((token) => /[0-9]/.test(token));
    const numOk = withDigit.length > 0 && withDigit.every((token) => words.includes(token));
    const allOk = tokens.every((token) => words.some((word) => word === token || word.startsWith(token)));
    if (bucket === wanted) return 100;
    if (bucket.startsWith(wanted + " ")) return 95;
    if (numOk && allOk) return 90;
    if (numOk) return 80 - Math.min(10, Math.abs(words.length - tokens.length));
    return 0;
  };

  const scored = new Map<string, number>();
  for (const row of results ?? []) {
    const bucket = bucketOf(row.r2_key);
    if (!bucket) continue;
    const value = bucketScore(bucket);
    if (value > 0) scored.set(bucket, value);
  }
  const best = Math.max(0, ...scored.values());
  const keep = new Set([...scored.entries()].filter(([, v]) => v >= Math.max(60, best - 12)).map(([k]) => k));

  const byTitle = new Map<string, { id: string; title: string; mime: string; bytes: number; folder: string }>();
  for (const row of results ?? []) {
    const folder = bucketOf(row.r2_key);
    if (!keep.has(folder)) continue;
    const file = { id: row.id, title: itemTitle(row.r2_key), mime: row.mime, bytes: row.bytes, folder };
    // The legacy library stores one sheet twice under a folder; keep the biggest.
    const key = folder + "::" + clean(file.title).replace(/[^a-z0-9\u0600-\u06ff]+/g, " ");
    const hit = byTitle.get(key);
    if (!hit || file.bytes > hit.bytes) byTitle.set(key, file);
  }
  const picked = [...byTitle.values()].sort((a, b) => a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title));

  return c.json({ total: picked.length, files: picked });
});

catalogRoutes.get("/catalog/compat/model", async (c) => {
  const id = (c.req.query("id") ?? "").trim();
  const name = (c.req.query("name") ?? "").trim();
  if (!id && !name) return c.json({ error: "id_required" }, 400);

  const doc = id
    ? await c.env.DB.prepare(`SELECT id, brand, model, data FROM compat_model_docs WHERE id = ?`)
        .bind(id)
        .first<{ id: string; brand: string; model: string; data: string }>()
    : await c.env.DB.prepare(
        `SELECT id, brand, model, data FROM compat_model_docs WHERE LOWER(model) = ? LIMIT 1`,
      )
        .bind(name.toLowerCase())
        .first<{ id: string; brand: string; model: string; data: string }>();

  const modelName = doc?.model ?? name;
  if (!modelName) return c.json({ error: "not_found" }, 404);

  const docParts = doc
    ? PART_KINDS.flatMap((kind) =>
        ((safeJson<Record<string, unknown>>(doc.data, {})[kind] as RawPart[] | undefined) ?? []).map(
          (part) => ({
            kind: kind.toUpperCase(),
            title: part.title ?? part.panel ?? "",
            extra: part.extra ?? "",
            models: (part.compat ?? [])
              .map((m) => ({ brand: m.brand ?? "", model: m.model ?? "", image: m.image ?? "" }))
              .filter((m) => m.model),
          }),
        ),
      ).filter((p) => p.title || p.models.length)
    : [];

  const brand = doc?.brand ?? (await brandForName(c.env.DB, modelName));
  const partRows = dedupeCards(await rowsForModel(c.env.DB, modelName, brand));
  if (!doc && !partRows.length) return c.json({ error: "not_found" }, 404);

  return c.json({
    id: doc?.id ?? "",
    brand: doc?.brand ?? "",
    model: modelName,
    image: doc ? String((safeJson<Record<string, unknown>>(doc.data, {}).selfImage as string) ?? "") : "",
    parts: [...partRows, ...docParts],
  });
});

/**
 * Search over both compat sources the app ships: the per-model docs (each part
 * with its phone list) and the part rows. Every hit is a complete row.
 */
/**
 * The whole compat library in one response. The app pulls this once and searches
 * on the phone afterwards, so browsing does not spend a request per keystroke.
 */
/** The parts table, shaped the way both the compat screen and the assistant read it. */
async function snapshotParts(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.category, p.name, p.sku,
              (SELECT json_group_array(json_object('brand', x.brand, 'model', x.model))
                 FROM (SELECT m.brand, m.model
                         FROM compatibilities c JOIN device_models m ON m.id = c.model_id
                        WHERE c.part_id = p.id ORDER BY m.brand, m.model) x) AS models
         FROM parts p ORDER BY p.category, p.name`,
    )
    .all<{ id: string; category: string; name: string; sku: string | null; models: string }>();
  return (results ?? []).map((p) => ({
    id: p.id,
    kind: p.category,
    name: p.name,
    sku: p.sku ?? "",
    models: safeJson<{ brand: string; model: string }[]>(p.models, []).filter((m) => m.model),
  }));
}

/** Parts alone, for phones whose cached snapshot predates them. */
catalogRoutes.get("/catalog/compat/parts", async (c) => {
  const parts = await snapshotParts(c.env.DB);
  const bytes = parts.reduce((sum, p) => sum + p.name.length + p.sku.length + p.models.length * 24, 0);
  return c.json(
    { version: `${parts.length}-${bytes}`, parts },
    200,
    { "cache-control": "private, max-age=600" },
  );
});

catalogRoutes.get("/catalog/compat/snapshot", async (c) => {
  const meta = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM compat_rows) AS rows,
            (SELECT COALESCE(SUM(LENGTH(models)), 0) FROM compat_rows) AS row_bytes,
            (SELECT COUNT(*) FROM compat_model_docs) AS docs,
            (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM compat_model_docs) AS doc_bytes,
            (SELECT COUNT(*) FROM parts) AS parts,
            (SELECT COALESCE(SUM(LENGTH(name) + LENGTH(COALESCE(sku, ''))), 0) FROM parts) AS part_bytes,
            (SELECT COUNT(*) FROM compatibilities) AS links`,
  ).first<Record<string, number>>();
  // Content, not just the id stamp: an owner edit changes neither count nor ids.
  const version = [
    meta?.rows ?? 0, meta?.row_bytes ?? 0, meta?.docs ?? 0, meta?.doc_bytes ?? 0,
    meta?.parts ?? 0, meta?.part_bytes ?? 0, meta?.links ?? 0,
  ].join("-");
  if (c.req.query("v") === version) return c.json({ version, unchanged: true });

  const user = c.get("user");
  if (user.role !== "owner" && user.role !== "admin") {
    const since = Date.now() - 86_400_000;
    const used = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM access_events WHERE user_id = ? AND reason = 'snapshot' AND ts > ?",
    )
      .bind(user.id, since)
      .first<{ n: number }>();
    if ((used?.n ?? 0) >= SNAPSHOTS_PER_DAY) {
      return c.json({ error: "quota_exceeded", reason: "snapshot" }, 429);
    }
    c.executionCtx.waitUntil(
      c.env.DB.prepare(
        "INSERT INTO access_events (user_id, item_id, action, reason, bytes, sid, ip, ts) VALUES (?, '', 'view', 'snapshot', 0, ?, ?, ?)",
      )
        .bind(user.id, c.get("sid") ?? "", c.req.header("cf-connecting-ip") ?? null, Date.now())
        .run(),
    );
  }

  const { results } = await c.env.DB.prepare(
    "SELECT id, brand, type, sub, models FROM compat_rows ORDER BY sort, id",
  ).all<{ id: string; brand: string; type: string; sub: string; models: string }>();
  const rows = (results ?? []).map((r) => ({
    id: r.id,
    brand: r.brand,
    type: r.type,
    sub: r.sub ?? "",
    models: safeJson<string[]>(r.models, []),
  }));
  const brands: Record<string, number> = {};
  for (const r of rows) brands[r.brand] = (brands[r.brand] ?? 0) + 1;
  // The phone searches its own copy, so the snapshot also carries the model docs
  // and the brand table the matcher reads. ~1 MB once per library version.
  const { results: docs } = await c.env.DB.prepare(
    "SELECT id, brand, model, data FROM compat_model_docs ORDER BY sort, id",
  ).all<{ id: string; brand: string; model: string; data: string }>();
  const parts = await snapshotParts(c.env.DB);
  return c.json(
    {
      version,
      // A copy of this file can turn up anywhere: the stamp says which account
      // pulled it, so a leaked archive is traced instead of argued about.
      trace: await traceStamp(user.id),
      rows,
      parts,
      brands,
      docs: docs ?? [],
      brand_rows: await brandRows(c.env.DB),
    },
    200,
    { "cache-control": "private, max-age=300" },
  );
});

catalogRoutes.get("/catalog/compat/search-rows", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const tokens = tokensOf(q);
  if (!tokens.length) return c.json({ total: 0, rows: [] });
  const brandKey = (c.req.query("brand") ?? "").trim().toLowerCase();
  const scoped = brandKey ? await resolveBrand(c.env.DB, brandKey) : null;
  const limit = clampLimit(c.req.query("limit") ?? "120");

  // A token must start a word: "smart 9" must not match "P Smart (2019)".
  const hitsModel = (name: string) => {
    const hay = normModel(name);
    return tokens.every((t) =>
      new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(hay),
    );
  };

  // Part rows: a row matches when one of its phones matches every token. Rows mix
  // brands, so a row inside a brand is kept when the row belongs to it or when the
  // matched phone is filed under it ("smart 9" lives in an itel row, is an Infinix).
  const owned = scoped
    ? (await rowOnlyIndex(c.env.DB, scoped.brands)).get(scoped.brand.key) ?? new Map<string, RowModelHit>()
    : null;
  const conds = [tokens.map(() => "LOWER(models) LIKE ?").join(" AND ")];
  const { results: rowHits } = await c.env.DB.prepare(
    `SELECT id, brand, type, sub, models FROM compat_rows${whereSql(conds)} ORDER BY sort, id LIMIT 2000`,
  )
    .bind(...tokens.map((t) => `%${t}%`))
    .all<{ id: string; brand: string; type: string; sub: string; models: string }>();

  const rows = (rowHits ?? [])
    .map((row) => ({ row, models: safeJson<string[]>(row.models, []) }))
    .filter((hit) => hit.models.some(hitsModel))
    .filter(
      (hit) =>
        !scoped ||
        // A row that carries no brand is shared by every brand, not somebody
        // else's, so scoping must never hide it.
        !hit.row.brand ||
        hit.row.brand === scoped.baseKey ||
        (owned?.size ? hit.models.some((m) => owned.has(dedupeKey("", normModel(m)))) : false),
    )
    .map<CompatCard>((hit) => ({
      id: hit.row.id,
      brand: hit.row.brand,
      kind: hit.row.type,
      title: hit.row.sub ?? "",
      extra: "",
      variants: 1,
      source: "row",
      models: hit.models.map((m) => ({ brand: hit.row.brand, model: m, image: "" })),
    }));

  // Model docs: a model matches by name; each of its parts becomes a full row.
  const docConds = [tokens.map(() => "search_text LIKE ?").join(" AND ")];
  const docBinds = tokens.map((t) => `%${t}%`);
  if (scoped) {
    docConds.push("REPLACE(UPPER(brand), '_', '') = REPLACE(UPPER(?), '_', '')");
    docBinds.push(scoped.baseKey);
  }
  const { results: docHits } = await c.env.DB.prepare(
    `SELECT id, brand, model, data FROM compat_model_docs${whereSql(docConds)} LIMIT 300`,
  )
    .bind(...docBinds)
    .all<{ id: string; brand: string; model: string; data: string }>();

  const docs = (docHits ?? [])
    .filter((doc) => hitsModel(doc.model))
    .flatMap((doc) => {
      const data = safeJson<Record<string, unknown>>(doc.data, {});
      return PART_KINDS.flatMap((kind) =>
        ((data[kind] as RawPart[] | undefined) ?? []).map<CompatCard>((part) => ({
          kind: kind.toUpperCase(),
          title: part.title ?? part.panel ?? "",
          extra: part.extra ?? "",
          variants: 1,
          source: "doc",
          model: doc.model,
          owner: doc.brand,
          models: (part.compat ?? [])
            .map((m) => ({ brand: m.brand ?? "", model: m.model ?? "", image: m.image ?? "" }))
            .filter((m) => m.model),
        })),
      ).filter((p) => p.title || p.models.length);
    });

  // Closest match first, screens first among equals; the client shows the score.
  const ranked = rankCards(dedupeCards([...rows, ...docs]), q, scoped?.baseKey ?? "");
  return c.json({ total: ranked.length, rows: ranked.slice(0, limit) });
});

interface BrandRow {
  key: string;
  label: string;
  brand_file: string;
  kind: string;
  keyword: string;
  group_key: string;
  group_label: string;
  sort: number;
}

const SUB_BRAND_EXCLUDE: Record<string, string[]> = {
  xiaomi: ["redmi", "poco"],
  realme: ["oppo"],
  huawei: ["honor"],
  vivo: ["iqoo"],
  infinix: ["tecno"],
};

async function brandRows(db: D1Database): Promise<BrandRow[]> {
  const { results } = await db
    .prepare(
      `SELECT key, label, brand_file, kind, keyword, group_key, group_label, sort
         FROM compat_brands
        ORDER BY sort, label`,
    )
    .all<BrandRow>();
  return results ?? [];
}

/** Sub-brands live inside a shared file, so browsing them is a keyword filter. */
async function resolveBrand(
  db: D1Database,
  key: string,
): Promise<{ brand: BrandRow; baseKey: string; brands: BrandRow[] } | null> {
  if (!key) return null;
  const brands = await brandRows(db);
  const brand = brands.find((b) => b.key === key);
  if (!brand) return null;
  const baseKey = brand.kind === "virtual" ? keyOfFile(brand.brand_file, brands) : brand.key;
  return { brand, baseKey, brands };
}

catalogRoutes.get("/catalog/compat/library/brands", async (c) => {
  const brands = await brandRows(c.env.DB);
  const { results } = await c.env.DB.prepare(
    `SELECT brand, COUNT(*) AS n FROM compat_rows GROUP BY brand`,
  ).all<{ brand: string; n: number }>();
  const totals = new Map((results ?? []).map((r) => [r.brand, Number(r.n)]));

  // Each carrier counts its own rows: a parent excludes its sub-brand rows, a sub-brand
  // counts the rows that mention its keyword, so the two never double-state a row.
  const counts = new Map<string, number>();
  for (const b of brands) {
    const base = b.kind === "virtual" ? keyOfFile(b.brand_file, brands) : b.key;
    const total = totals.get(base) ?? 0;
    const keyword = b.kind === "virtual" ? `%${b.keyword.toLowerCase()}%` : "";
    const exclusions = b.kind === "virtual" ? [] : SUB_BRAND_EXCLUDE[base] ?? [];
    if (!keyword && !exclusions.length) {
      counts.set(b.key, total);
      continue;
    }
    const where = ["brand = ?"];
    const binds: string[] = [base];
    if (keyword) {
      where.push("LOWER(models) LIKE ?");
      binds.push(keyword);
    }
    for (const kw of exclusions) {
      where.push("LOWER(models) NOT LIKE ?");
      binds.push(`%${kw}%`);
    }
    const row = await c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM compat_rows WHERE ${where.join(" AND ")}`,
    )
      .bind(...binds)
      .first<{ n: number }>();
    counts.set(b.key, Number(row?.n ?? 0));
  }

  const modelDocs = await c.env.DB.prepare(
    "SELECT UPPER(brand) AS brand, model, search_text FROM compat_model_docs",
  ).all<{ brand: string; model: string; search_text: string }>();
  const modelCounts = new Map<string, number>();
  for (const b of brands) {
    const base = b.kind === "virtual" ? keyOfFile(b.brand_file, brands) : b.key;
    const keyword = b.kind === "virtual" ? b.keyword.toLowerCase() : "";
    // Count names, not rows: the mirror lists some phones twice under two spellings.
    const names = new Set<string>();
    for (const row of modelDocs.results ?? []) {
      if (row.brand.toLowerCase().replace(/[^a-z0-9]/g, "") !== base.toLowerCase().replace(/[^a-z0-9]/g, "")) continue;
      if (keyword && !(row.search_text ?? "").toLowerCase().includes(keyword)) continue;
      names.add(dedupeKey(base, row.model));
    }
    modelCounts.set(b.key, names.size);
  }

  // Phones that exist only as row entries still belong to a brand on the grid, and
  // a sub-brand only counts the ones that carry its own word.
  const rowOnly = await rowOnlyIndex(c.env.DB, brands);
  const rowOnlyCount = (b: BrandRow): number => rowOnly.get(b.key)?.size ?? 0;

  const described = brands.map((b) => {
    const docs = modelCounts.get(b.key) ?? 0;
    const extra = rowOnlyCount(b);
    return {
      key: b.key,
      label: b.label,
      file: b.brand_file,
      kind: b.kind,
      keyword: b.keyword,
      group: b.group_key,
      groupLabel: b.group_label,
      rows: counts.get(b.key) ?? 0,
      docs,
      rowOnly: extra,
      models: docs + extra,
    };
  });

  const groups = new Map<string, { key: string; label: string; refs: string[] }>();
  for (const b of described) {
    if (!b.group) continue;
    const g = groups.get(b.group) ?? { key: b.group, label: b.groupLabel, refs: [] };
    g.refs.push(b.key);
    groups.set(b.group, g);
  }

  const total = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM compat_rows").first<{ n: number }>();
  return c.json({ brands: described, groups: [...groups.values()], total: Number(total?.n ?? 0) });
});

function whereSql(conds: string[]): string {
  return conds.length ? ` WHERE ${conds.join(" AND ")}` : "";
}

function keyOfFile(file: string, brands: BrandRow[]): string {
  return brands.find((b) => b.kind === "base" && b.brand_file === file)?.key ?? "";
}

/** WHERE terms for one brand: parent hides sub-brand rows, sub-brand keeps only its own. */
function brandFilter(resolved: { brand: BrandRow; baseKey: string } | null): {
  conds: string[];
  binds: string[];
} {
  if (!resolved) return { conds: [], binds: [] };
  const { brand, baseKey } = resolved;
  const clauses = ["brand = ?"];
  const binds = [baseKey];
  if (brand.kind === "virtual") {
    clauses.push("LOWER(models) LIKE ?");
    binds.push(`%${brand.keyword.toLowerCase()}%`);
  } else {
    for (const kw of SUB_BRAND_EXCLUDE[baseKey] ?? []) {
      clauses.push("LOWER(models) NOT LIKE ?");
      binds.push(`%${kw}%`);
    }
  }
  return { conds: clauses, binds };
}

catalogRoutes.get("/catalog/compat/library/types", async (c) => {
  const key = (c.req.query("brand") ?? "").trim().toLowerCase();
  const brand = await resolveBrand(c.env.DB, key);
  const filter = brandFilter(brand);
  const { results } = await c.env.DB.prepare(
    `SELECT type, COUNT(*) AS rows FROM compat_rows${whereSql(filter.conds)}
      GROUP BY type
      ORDER BY CASE type WHEN 'SCREEN' THEN 0 WHEN 'BATTERY' THEN 1 WHEN 'GLASS' THEN 2 ELSE 3 END, rows DESC`,
  )
    .bind(...filter.binds)
    .all<{ type: string; rows: number }>();
  return c.json({ brand: key, types: results ?? [] });
});

/** Whole compat pool of one brand+type — the client searches it locally. */
catalogRoutes.get("/catalog/compat/library/pool", async (c) => {
  const key = (c.req.query("brand") ?? "").trim().toLowerCase();
  const type = (c.req.query("type") ?? "").trim().toUpperCase();
  if (!key) return c.json({ error: "brand_required" }, 400);
  const brand = await resolveBrand(c.env.DB, key);
  if (!brand) return c.json({ error: "brand_unknown" }, 404);

  const filter = brandFilter(brand);
  const conds = [...filter.conds, "(? = '' OR type = ?)"];
  const { results } = await c.env.DB.prepare(
    `SELECT id, brand, type, sub, models FROM compat_rows${whereSql(conds)}
      ORDER BY sort, id
      LIMIT 2000`,
  )
    .bind(...filter.binds, type, type)
    .all<{ id: string; brand: string; type: string; sub: string; models: string }>();

  const rows = (results ?? []).map(toCompatRow);
  return c.json({ brand: key, type, total: rows.length, rows });
});

catalogRoutes.get("/catalog/compat/library/search", async (c) => {
  const key = (c.req.query("brand") ?? "").trim().toLowerCase();
  const type = (c.req.query("type") ?? "").trim().toUpperCase();
  const q = (c.req.query("q") ?? "").trim();
  const limit = clampLimit(c.req.query("limit"));
  if (q.length < MIN_QUERY) return c.json({ total: 0, rows: [] });

  const brand = await resolveBrand(c.env.DB, key);
  const filter = brandFilter(brand);
  const conds = [...filter.conds, "(? = '' OR type = ?)"];
  const { results } = await c.env.DB.prepare(
    `SELECT id, brand, type, sub, models FROM compat_rows${whereSql(conds)}
      ORDER BY sort, id
      LIMIT 4000`,
  )
    .bind(...filter.binds, type, type)
    .all<{ id: string; brand: string; type: string; sub: string; models: string }>();

  const matches = searchCompatRows((results ?? []).map(toCompatRow), q, limit);
  return c.json({ total: matches.length, rows: matches });
});

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toCompatRow(row: { id: string; brand: string; type: string; sub: string; models: string }): CompatRow {
  return {
    id: row.id,
    brand: row.brand,
    type: row.type,
    sub: row.sub ?? "",
    models: safeJson<string[]>(row.models, []),
  };
}

catalogRoutes.get("/catalog/compat/by-model", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const limit = clampLimit(c.req.query("limit"));
  if (q.length < 2) return c.json({ models: [] });

  const { results } = await c.env.DB.prepare(
    `SELECT m.id, m.brand, m.model,
            (SELECT json_group_array(json_object('category', x.category, 'name', x.name, 'sku', x.sku))
               FROM (SELECT p.category, p.name, p.sku
                       FROM compatibilities c JOIN parts p ON p.id = c.part_id
                      WHERE c.model_id = m.id
                      ORDER BY p.category, p.name) x) AS parts
       FROM device_models m
      WHERE lower(m.brand || ' ' || m.model) LIKE '%' || ? || '%'
      ORDER BY (lower(m.model) = ?) DESC, length(m.model), m.brand, m.model
      LIMIT ?`,
  )
    .bind(q, q, limit)
    .all();
  return c.json({ models: results ?? [] });
});

/** Stable short stamp of an account id, so the owner can match a leaked copy. */
function traceStamp(userId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < userId.length; i += 1) h = Math.imul(h ^ userId.charCodeAt(i), 0x01000193) >>> 0;
  return "fp-" + h.toString(16).padStart(8, "0");
}

function clampLimit(raw: string | undefined): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

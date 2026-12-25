import { Hono } from "hono";
import type { AppEnv } from "../env";
import { MIN_QUERY, searchCompatRows, type CompatRow } from "../lib/compat-search";
import { requireAuth } from "../middleware/require-auth";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export const catalogRoutes = new Hono<AppEnv>();

catalogRoutes.use("*", requireAuth);

catalogRoutes.get("/catalog/sections", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, parent_id, title, sort,
            (SELECT COUNT(*) FROM items i WHERE i.section_id = sections.id) AS files
       FROM sections ORDER BY sort, title`,
  ).all();
  return c.json({ sections: results ?? [] });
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
  const sectionId = (c.req.query("sectionId") ?? "").trim();
  const q = (c.req.query("q") ?? "").trim().toLowerCase();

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
  return c.json({ devices: results ?? [] });
});

catalogRoutes.get("/library/items", async (c) => {
  const sectionId = (c.req.query("sectionId") ?? "").trim();
  const device = (c.req.query("device") ?? "").trim();
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const limit = clampLimit(c.req.query("limit"));

  const { results } = await c.env.DB.prepare(
    `SELECT id, section_id, title, mime, bytes, chunks, sensitivity, device
       FROM items
      WHERE (? = '' OR section_id = ?)
        AND (? = '' OR device = ?)
        AND (? = '' OR lower(title) LIKE '%' || ? || '%')
      ORDER BY title
      LIMIT ?`,
  )
    .bind(sectionId, sectionId, device, device, q, q, limit)
    .all();
  return c.json({ items: results ?? [] });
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

catalogRoutes.get("/catalog/compat/library/brands", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT b.key, b.label, b.members, b.brand_file,
            (SELECT COUNT(*) FROM compat_rows r WHERE r.brand = b.key) AS rows
       FROM compat_brands b
      ORDER BY b.sort, b.label`,
  ).all<{ key: string; label: string; members: string; brand_file: string; rows: number }>();
  return c.json({
    brands: (results ?? []).map((b) => ({
      key: b.key,
      label: b.label,
      file: b.brand_file,
      rows: b.rows,
      members: safeJson<string[]>(b.members, []),
    })),
  });
});

catalogRoutes.get("/catalog/compat/library/types", async (c) => {
  const brand = (c.req.query("brand") ?? "").trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    `SELECT type, COUNT(*) AS rows
       FROM compat_rows
      WHERE (? = '' OR brand = ?)
      GROUP BY type
      ORDER BY CASE type WHEN 'SCREEN' THEN 0 WHEN 'BATTERY' THEN 1 WHEN 'GLASS' THEN 2 ELSE 3 END, rows DESC`,
  )
    .bind(brand, brand)
    .all<{ type: string; rows: number }>();
  return c.json({ types: results ?? [] });
});

/** Whole compat pool of one brand+type — the client searches it locally. */
catalogRoutes.get("/catalog/compat/library/pool", async (c) => {
  const brand = (c.req.query("brand") ?? "").trim().toLowerCase();
  const type = (c.req.query("type") ?? "").trim().toUpperCase();
  if (!brand) return c.json({ error: "brand_required" }, 400);

  const { results } = await c.env.DB.prepare(
    `SELECT id, brand, type, sub, models
       FROM compat_rows
      WHERE brand = ? AND (? = '' OR type = ?)
      ORDER BY sort, id
      LIMIT 2000`,
  )
    .bind(brand, type, type)
    .all<{ id: string; brand: string; type: string; sub: string; models: string }>();

  const rows = (results ?? []).map(toCompatRow);
  return c.json({ brand, type, total: rows.length, rows });
});

catalogRoutes.get("/catalog/compat/library/search", async (c) => {
  const brand = (c.req.query("brand") ?? "").trim().toLowerCase();
  const type = (c.req.query("type") ?? "").trim().toUpperCase();
  const q = (c.req.query("q") ?? "").trim();
  const limit = clampLimit(c.req.query("limit"));
  if (q.length < MIN_QUERY) return c.json({ total: 0, rows: [] });

  const { results } = await c.env.DB.prepare(
    `SELECT id, brand, type, sub, models
       FROM compat_rows
      WHERE (? = '' OR brand = ?)
        AND (? = '' OR type = ?)
      ORDER BY sort, id
      LIMIT 4000`,
  )
    .bind(brand, brand, type, type)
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

function clampLimit(raw: string | undefined): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

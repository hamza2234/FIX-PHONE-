import { Hono } from "hono";
import type { AppEnv } from "../env";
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

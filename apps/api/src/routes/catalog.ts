import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireAuth } from "../middleware/require-auth";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export const catalogRoutes = new Hono<AppEnv>();

catalogRoutes.use("*", requireAuth);

catalogRoutes.get("/catalog/sections", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, parent_id, title, sort FROM sections ORDER BY sort, title",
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

catalogRoutes.get("/library/items", async (c) => {
  const sectionId = (c.req.query("sectionId") ?? "").trim();
  const limit = clampLimit(c.req.query("limit"));

  const { results } = await c.env.DB.prepare(
    `SELECT id, section_id, title, mime, bytes, chunks, sensitivity
       FROM items
      WHERE (? = '' OR section_id = ?)
      ORDER BY title
      LIMIT ?`,
  )
    .bind(sectionId, sectionId, limit)
    .all();
  return c.json({ items: results ?? [] });
});

function clampLimit(raw: string | undefined): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

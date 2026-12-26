import { Hono } from "hono";
import type { AppEnv } from "../env";
import { configValue } from "../lib/access";
import { requireAuth } from "../middleware/require-auth";

export const announcementRoutes = new Hono<AppEnv>();

// Shown on the app home screen; empty text means the owner has nothing to say.
announcementRoutes.get("/", requireAuth, async (c) => {
  const image = await configValue(c.env.DB, "announce_image", "");
  const [title, text, support] = await Promise.all([
    configValue(c.env.DB, "announce_title", ""),
    configValue(c.env.DB, "announce_text", ""),
    configValue(c.env.DB, "support_phone", ""),
  ]);
  const stamp = await configValue(c.env.DB, "announce_image_at", "");
  return c.json({
    title,
    text,
    support_phone: support,
    image: image ? `/v1/announcement/image?v=${stamp || "1"}` : "",
  });
});

// The picture goes with the announcement, so it is public like the text and
// cached at the edge; the owner can replace or clear it from the dashboard.
announcementRoutes.get("/image", async (c) => {
  const key = await configValue(c.env.DB, "announce_image", "");
  if (!key) return c.json({ error: "no_image" }, 404);
  const object = await c.env.CONTENT.get(key);
  if (!object) return c.json({ error: "no_image" }, 404);
  // The URL carries the upload stamp, so a replaced picture gets a new URL and
  // this one can live on the phone forever: no re-download on every home visit.
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "image/jpeg",
      "content-length": String(object.size),
      "cache-control": "public, max-age=31536000, immutable",
      "content-disposition": "inline",
      etag: object.httpEtag,
    },
  });
});

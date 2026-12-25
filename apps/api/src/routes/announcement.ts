import { Hono } from "hono";
import type { AppEnv } from "../env";
import { configValue } from "../lib/access";
import { requireAuth } from "../middleware/require-auth";

export const announcementRoutes = new Hono<AppEnv>();

// Shown on the app home screen; empty text means the owner has nothing to say.
announcementRoutes.get("/", requireAuth, async (c) => {
  const [title, text] = await Promise.all([
    configValue(c.env.DB, "announce_title", ""),
    configValue(c.env.DB, "announce_text", ""),
  ]);
  return c.json({ title, text });
});

import { Hono } from "hono";
import { getAuth } from "../auth";
import type { AppEnv } from "../env";

export const authRoutes = new Hono<AppEnv>();

// better-auth serves the whole auth surface (sign-up, sign-in, get-session,
// sign-out, admin ban/unban, JWT) and owns its own tables.
authRoutes.on(["GET", "POST"], "/*", (c) => getAuth(c.env).handler(c.req.raw));

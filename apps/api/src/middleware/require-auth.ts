import type { MiddlewareHandler } from "hono";
import { getAuth } from "../auth";
import type { AppEnv } from "../env";

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await getAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "unauthorized" }, 401);

  const user = session.user as typeof session.user & { role?: string | null; banned?: boolean | null };
  if (user.banned) return c.json({ error: "account_disabled" }, 403);

  c.set("user", { id: user.id, email: user.email, role: user.role ?? "user" });
  c.set("sid", session.session.id);
  await next();
};

export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("user").role !== "owner") {
    return c.json({ error: "forbidden" }, 403);
  }
  await next();
};

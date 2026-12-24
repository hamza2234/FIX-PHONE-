import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import {
  activeDeviceIds,
  findUserByEmail,
  findUserById,
  getSession,
  insertSession,
  insertUser,
  maxDevicesFor,
  revokeSession,
  touchSession,
} from "../db";
import type { AppEnv } from "../env";
import { deviceAllowed } from "../lib/device-limit";
import { importJwtKey, signJwt, verifyJwt } from "../lib/jwt";
import { hashPassword, passwordProblem, verifyPassword } from "../lib/password";

const ACCESS_TTL_SECONDS = 60 * 60;

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return c.json({ error: "unauthorized" }, 401);

  const claims = await verifyJwt(token, await importJwtKey(c.env.AUTH_JWT_KEY));
  if (!claims) return c.json({ error: "invalid_token" }, 401);

  const session = await getSession(c.env.DB, claims.sid);
  if (!session || session.revoked_at !== null || session.user_id !== claims.sub) {
    return c.json({ error: "session_revoked" }, 401);
  }

  const user = await findUserById(c.env.DB, claims.sub);
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (user.status !== "active") return c.json({ error: "account_disabled" }, 403);

  c.set("user", { id: user.id, email: user.email, role: user.role });
  c.set("sid", claims.sid);
  await touchSession(c.env.DB, claims.sid, Date.now());
  await next();
};

export const authRoutes = new Hono<AppEnv>();

authRoutes.post("/signup", async (c) => {
  const body = await c.req.json().catch(() => null);
  const payload = body as { email?: unknown; password?: unknown; deviceId?: unknown } | null;
  if (!payload || typeof payload.email !== "string" || typeof payload.password !== "string") {
    return c.json({ error: "invalid_payload" }, 400);
  }

  const email = payload.email.trim().toLowerCase();
  if (!isEmail(email)) return c.json({ error: "invalid_email" }, 400);

  const problem = passwordProblem(payload.password);
  if (problem) return c.json({ error: problem }, 400);

  if (typeof payload.deviceId !== "string" || payload.deviceId.length < 4) {
    return c.json({ error: "device_id_required" }, 400);
  }

  if (await findUserByEmail(c.env.DB, email)) {
    return c.json({ error: "email_taken" }, 409);
  }

  const now = Date.now();
  const userId = crypto.randomUUID();
  await insertUser(c.env.DB, {
    id: userId,
    email,
    passwordHash: await hashPassword(payload.password),
    role: "user",
    now,
  });

  const sid = await openSession(c, userId, payload.deviceId, now);
  const token = await signJwt(
    { sub: userId, sid, role: "user", ttlSeconds: ACCESS_TTL_SECONDS },
    await importJwtKey(c.env.AUTH_JWT_KEY),
    now,
  );

  return c.json(
    { token, expiresIn: ACCESS_TTL_SECONDS, user: { id: userId, email, role: "user" } },
    201,
  );
});

authRoutes.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const payload = body as { email?: unknown; password?: unknown; deviceId?: unknown } | null;
  if (!payload || typeof payload.email !== "string" || typeof payload.password !== "string") {
    return c.json({ error: "invalid_payload" }, 400);
  }
  if (typeof payload.deviceId !== "string" || payload.deviceId.length < 4) {
    return c.json({ error: "device_id_required" }, 400);
  }

  const now = Date.now();
  const user = await findUserByEmail(c.env.DB, payload.email);
  if (!user || !(await verifyPassword(payload.password, user.password_hash))) {
    return c.json({ error: "invalid_credentials" }, 401);
  }
  if (user.status !== "active") return c.json({ error: "account_disabled" }, 403);

  const maxDevices = await maxDevicesFor(c.env.DB, user.id, now);
  const devices = await activeDeviceIds(c.env.DB, user.id);
  if (!deviceAllowed(maxDevices, devices, payload.deviceId)) {
    return c.json({ error: "device_limit_reached", maxDevices }, 403);
  }

  const sid = await openSession(c, user.id, payload.deviceId, now);
  const token = await signJwt(
    { sub: user.id, sid, role: user.role, ttlSeconds: ACCESS_TTL_SECONDS },
    await importJwtKey(c.env.AUTH_JWT_KEY),
    now,
  );

  return c.json({
    token,
    expiresIn: ACCESS_TTL_SECONDS,
    user: { id: user.id, email: user.email, role: user.role },
  });
});

authRoutes.post("/refresh", requireAuth, async (c) => {
  const user = c.get("user");
  const token = await signJwt(
    { sub: user.id, sid: c.get("sid"), role: user.role, ttlSeconds: ACCESS_TTL_SECONDS },
    await importJwtKey(c.env.AUTH_JWT_KEY),
  );
  return c.json({ token, expiresIn: ACCESS_TTL_SECONDS });
});

authRoutes.get("/session", requireAuth, (c) => {
  return c.json({ user: c.get("user"), sid: c.get("sid") });
});

authRoutes.post("/logout", requireAuth, async (c) => {
  await revokeSession(c.env.DB, c.get("sid"), Date.now());
  return c.json({ ok: true });
});

async function openSession(
  c: { env: AppEnv["Bindings"]; req: { header: (name: string) => string | undefined } },
  userId: string,
  deviceId: string,
  now: number,
): Promise<string> {
  const sid = crypto.randomUUID();
  await insertSession(c.env.DB, {
    sid,
    userId,
    deviceId,
    ip: c.req.header("cf-connecting-ip") ?? null,
    userAgent: c.req.header("user-agent") ?? null,
    now,
  });
  return sid;
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

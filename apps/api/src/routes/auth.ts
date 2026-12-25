import { Hono } from "hono";
import { getAuth } from "../auth";
import { grantDays, trialDays } from "../lib/access";
import { bindDevice, boundDevice, deviceOwner, maskEmail } from "../lib/device-binding";
import type { AppEnv } from "../env";

export const authRoutes = new Hono<AppEnv>();

const DEVICE_PATHS = new Set(["/sign-in/email", "/sign-up/email"]);

/**
 * An account belongs to one phone. The binding is a stored row, not a live
 * session, so signing out or letting a session expire never frees the account
 * for another device: only support releases it.
 */
authRoutes.use("*", async (c, next) => {
  const path = c.req.path.replace(/^\/api\/auth/, "");
  if (c.req.method !== "POST" || !DEVICE_PATHS.has(path)) return next();

  const body = (await c.req.raw
    .clone()
    .json()
    .catch(() => null)) as { email?: string; deviceId?: string } | null;
  const deviceId = (c.req.header("x-device-id") ?? body?.deviceId ?? "").trim();
  if (!deviceId) return c.json({ message: "device_id_required" }, 400);

  const email = (body?.email ?? "").trim().toLowerCase();

  if (path === "/sign-up/email") {
    const owner = await deviceOwner(c.env.DB, deviceId);
    if (owner) {
      const support = await c.env.DB.prepare("SELECT value FROM app_config WHERE key = 'support_phone'")
        .first<{ value: string }>();
      return c.json(
        {
          code: "device_claimed",
          email: maskEmail(owner.email),
          support: support?.value ?? "",
          message: "device_claimed",
        },
        409,
      );
    }
  }

  if (path === "/sign-up/email" || !email) {
    await next();
    // A new account is bound to the phone that created it.
    if (path === "/sign-up/email" && c.res.status === 200) {
      const created = await c.env.DB.prepare('SELECT id FROM "user" WHERE lower(email) = ?')
        .bind(email)
        .first<{ id: string }>();
      if (created) {
        await bindDevice(c.env.DB, created.id, deviceId);
        // Every new account starts with the trial the owner set in the dashboard.
        const days = await trialDays(c.env.DB);
        if (days > 0) await grantDays(c.env.DB, created.id, days);
      }
    }
    return;
  }

  const account = await c.env.DB.prepare('SELECT id, role FROM "user" WHERE lower(email) = ?')
    .bind(email)
    .first<{ id: string; role: string | null }>();
  if (!account) return next();

  // Staff are exempt: locking the owner out also locks the recovery path.
  if (account.role === "owner" || account.role === "admin") return next();

  const bound = await boundDevice(c.env.DB, account.id);

  await next();
  if (c.res.status !== 200) return;
  if (bound && bound !== deviceId) {
    // A reinstall, a repair, a new phone: a real owner is never refused. The phone
    // that holds the account moves, and the move is recorded for the dashboard.
    await c.env.DB.prepare("DELETE FROM device_bindings WHERE user_id = ?").bind(account.id).run();
    await bindDevice(c.env.DB, account.id, deviceId);
    await c.env.DB.prepare(
      "INSERT INTO admin_audit_log (actor_id, action, target, detail, ts) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(account.id, "device_moved", account.id, `${bound} -> ${deviceId}`, Date.now())
      .run();
  } else if (!bound) {
    await bindDevice(c.env.DB, account.id, deviceId);
  }
});

authRoutes.on(["GET", "POST"], "/*", (c) => getAuth(c.env).handler(c.req.raw));

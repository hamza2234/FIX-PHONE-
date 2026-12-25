import { Hono } from "hono";
import { getAuth } from "../auth";
import { trialDays } from "../lib/access";
import {
  bindDevice,
  boundDevice,
  accountLabel,
  deviceOwner,
  handsetTrialUsed,
  hashPart,
  maskEmail,
  rebindDevice,
  samePhoneOwner,
} from "../lib/device-binding";
import type { AppEnv } from "../env";

export const authRoutes = new Hono<AppEnv>();

const DEVICE_PATHS = new Set(["/sign-in/email", "/sign-up/email"]);
// A device id is the phone's Android-id digest or a browser UUID. Anything else
// is a probe, and a value the throttle table would grow on.
const DEVICE_ID = /^[A-Za-z0-9._:-]{8,96}$/;
const SIGNUPS_PER_IP_HOUR = 3;
const SIGNUPS_PER_DEVICE_HOUR = 3;
const HOUR = 3_600_000;
// Long enough to catch "uninstall, reinstall, sign up again" the same evening,
// short enough that a phone resold or reflashed later is not treated as abuse.
const SAME_PHONE_DAYS = 7;
// A handset that already opened an account does not open a second free trial.
// One year keeps a resold phone from being branded forever.
const TRIAL_REUSE_DAYS = 365;
const FP = /^[0-9a-fA-F]{8,64}$/;

/**
 * Ids the browser invents ("dev-…") are the ones a reinstall wipes, so they are
 * the ones that need the fingerprint check. The APK's id is derived from the
 * handset and survives a reinstall on its own, so two phones of the same model
 * behind one router never look alike.
 */
const isBrowserId = (deviceId: string) => deviceId.startsWith("dev-");

/** The handset's hardware profile, as the app sends it (never reversible). */
function fingerprintOf(header: (name: string) => string | undefined): string {
  const value = (header("x-device-fp") ?? "").trim();
  return FP.test(value) ? value.toLowerCase() : "";
}

/** The device id sent with a sign-up/sign-in, from the header or the body. */
function deviceOf(header: (name: string) => string | undefined, body: unknown): string {
  const fromBody =
    body && typeof body === "object" && typeof (body as { deviceId?: unknown }).deviceId === "string"
      ? (body as { deviceId: string }).deviceId
      : "";
  return (header("x-device-id") ?? fromBody ?? "").trim();
}

async function signupCounts(db: D1Database, ip: string, deviceId: string, since: number) {
  try {
    const [byIp, byDevice] = await Promise.all([
      db
        .prepare("SELECT COUNT(*) AS n FROM signup_attempts WHERE ip = ? AND ts > ?")
        .bind(ip, since)
        .first<{ n: number }>(),
      db
        .prepare("SELECT COUNT(*) AS n FROM signup_attempts WHERE device_id = ? AND ts > ?")
        .bind(deviceId, since)
        .first<{ n: number }>(),
    ]);
    return { byIp: byIp?.n ?? 0, byDevice: byDevice?.n ?? 0 };
  } catch {
    // The throttle is a guard, not the product: a table that a half-applied
    // deployment never created must not turn sign-up into "server unavailable".
    return { byIp: 0, byDevice: 0 };
  }
}

async function supportPhone(db: D1Database): Promise<string> {
  const row = await db
    .prepare("SELECT value FROM app_config WHERE key = 'support_phone'")
    .first<{ value: string }>();
  return row?.value ?? "";
}

/**
 * An account belongs to one phone. The binding is a stored row, not a live
 * session, so signing out or letting a session expire never frees the account
 * for another device: only support releases it.
 *
 * A reinstall keeps the same device id (the APK derives it from
 * Settings.Secure.ANDROID_ID), so the owner signs straight back into the same
 * account and the same subscription. A different phone is refused after the
 * password is verified, never moved silently.
 */
authRoutes.use("*", async (c, next) => {
  const path = c.req.path.replace(/^\/api\/auth/, "");
  if (c.req.method !== "POST" || !DEVICE_PATHS.has(path)) return next();

  const body = (await c.req.raw
    .clone()
    .json()
    .catch(() => null)) as { email?: string; deviceId?: string; country?: string } | null;
  const deviceId = deviceOf((name) => c.req.header(name), body);
  if (!deviceId) return c.json({ code: "device_id_required", message: "device_id_required" }, 400);
  if (!DEVICE_ID.test(deviceId)) {
    return c.json({ code: "device_id_invalid", message: "device_id_invalid" }, 400);
  }

  const email = (body?.email ?? "").trim().toLowerCase();
  // Exactly two letters or nothing: "Iraq" must not be stored as "IR".
  const rawCountry = String(body?.country ?? "").trim();
  const country = rawCountry.toUpperCase();
  const hasCountry = /^[A-Za-z]{2}$/.test(rawCountry);

  if (path === "/sign-up/email") {
    // The throttle bucket and the stored address hash must agree with the ones
    // /v1/device/check uses, so both read the header the same way.
    const ip = c.req.header("cf-connecting-ip") ?? "";
    const counts = await signupCounts(c.env.DB, ip || "unknown", deviceId, Date.now() - HOUR);
    // Accounts are the expensive thing here: three an hour per address or phone
    // is plenty for a person and far too few for a farm.
    if (counts.byIp >= SIGNUPS_PER_IP_HOUR || counts.byDevice >= SIGNUPS_PER_DEVICE_HOUR) {
      return c.json({ code: "too_many_signups", message: "too_many_signups", retry_after: 900 }, 429);
    }

    const fpHash = hashPart(fingerprintOf((name) => c.req.header(name)));
    const ipHash = hashPart(ip);
    // A handset keeps the right to open a fresh account (the old one may have
    // been deleted, or was never theirs), but not to a second free trial.
    // Refusing the sign-up outright only made real users give up.
    const trialSpent = isBrowserId(deviceId)
      ? await handsetTrialUsed(c.env.DB, fpHash, Date.now() - TRIAL_REUSE_DAYS * 86_400_000)
      : false;

    const owner = await deviceOwner(c.env.DB, deviceId);
    if (owner) {
      return c.json(
        {
          code: "device_claimed",
          email: maskEmail(owner.email),
          label: accountLabel(owner.email),
          support: await supportPhone(c.env.DB),
          message: "device_claimed",
        },
        409,
      );
    }

    await next();

    // A new account is bound to the phone that created it, and only a real
    // account (200) spends sign-up budget: a rejected attempt learns nothing.
    if (c.res.status === 200) {
      await c.env.DB.prepare("INSERT INTO signup_attempts (ip, device_id, ts) VALUES (?, ?, ?)")
        .bind(ip || "unknown", deviceId, Date.now())
        .run();

      const created = await c.env.DB.prepare('SELECT id FROM "user" WHERE lower(email) = ?')
        .bind(email)
        .first<{ id: string }>();
      if (created) {
        await bindDevice(c.env.DB, created.id, deviceId, { fpHash, ipHash });
        // The country belongs to the number: it decides the dialling code, and
        // support reads it to know which numbers they are looking after.
        if (hasCountry) {
          await c.env.DB.prepare('UPDATE "user" SET country = ? WHERE id = ?')
            .bind(country, created.id)
            .run();
        }
        // Every new account starts with the trial the owner set in the dashboard,
        // unless this handset already spent one. A row always exists for a trial,
        // even with zero days: a silent absence made "no subscription" look like a
        // lost subscription. No row at all is the free plan: locked, not "expired".
        if (trialSpent) return;
        const days = await trialDays(c.env.DB);
        const stamp = Date.now();
        await c.env.DB.prepare(
          `INSERT INTO subscriptions (id, user_id, plan_id, status, period_end, created_at, updated_at)
           VALUES (?, ?, 'trial', 'active', ?, ?, ?)`,
        )
          .bind(`sub_${created.id}`, created.id, stamp + days * 86400000, stamp, stamp)
          .run();
      }
    }
    return;
  }

  const account = await c.env.DB.prepare('SELECT id, email, role FROM "user" WHERE lower(email) = ?')
    .bind(email)
    .first<{ id: string; email: string; role: string | null }>();
  if (!account) return next();

  // Staff are exempt: locking the owner out also locks the recovery path.
  if (account.role === "owner" || account.role === "admin") return next();

  const bound = await boundDevice(c.env.DB, account.id);
  if (!bound) {
    await next();
    if (c.res.status === 200) await bindDevice(c.env.DB, account.id, deviceId);
    return;
  }

  if (bound === deviceId) return next();

  // Same phone, forgotten id (app data cleared, or the shell changed its
  // hashing): the account follows the handset instead of being locked out.
  const fp = fingerprintOf((name) => c.req.header(name));
  const ip = c.req.header("cf-connecting-ip") ?? "";
  const handset = isBrowserId(deviceId)
    ? await samePhoneOwner(
        c.env.DB,
        hashPart(fp),
        hashPart(ip),
        Date.now() - SAME_PHONE_DAYS * 86_400_000,
        account.id,
      )
    : null;
  if (handset) {
    await rebindDevice(c.env.DB, account.id, deviceId);
    await c.env.DB.prepare(
      "INSERT INTO admin_audit_log (actor_id, action, target, detail, ts) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(account.id, "device_rebind", account.id, `${bound} -> ${deviceId}`, Date.now())
      .run();
    return next();
  }

  // Different phone. The password is checked first so a wrong guess learns
  // nothing about the account, then the session it created is thrown away.
  await next();
  if (c.res.status !== 200) return;

  await c.env.DB.prepare('DELETE FROM "session" WHERE "userId" = ? AND "deviceId" = ?')
    .bind(account.id, deviceId)
    .run();
  await c.env.DB.prepare(
    "INSERT INTO admin_audit_log (actor_id, action, target, detail, ts) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(account.id, "device_move_blocked", account.id, `${bound} -> ${deviceId}`, Date.now())
    .run();

  const refusal = {
    code: "device_already_bound",
    message: "device_already_bound",
    email: maskEmail(account.email),
    label: accountLabel(account.email),
    support: await supportPhone(c.env.DB),
  };
  // The sign-in already answered; replace that response instead of returning a
  // second one, otherwise the token reaches the wrong phone.
  c.res = new Response(JSON.stringify(refusal), {
    status: 403,
    headers: { "content-type": "application/json" },
  });
  return c.res;
});

authRoutes.on(["GET", "POST"], "/*", (c) => getAuth(c.env).handler(c.req.raw));

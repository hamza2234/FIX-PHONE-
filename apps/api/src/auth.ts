import { betterAuth } from "better-auth";
import { admin, bearer, jwt } from "better-auth/plugins";
import { MAX_STAFF_DEVICES, deviceAllowed } from "./lib/device-limit";
import { kyselyAdapter } from "@better-auth/kysely-adapter";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";
import type { Env } from "./env";

type Auth = ReturnType<typeof build>;

/**
 * One instance per request on purpose. Kysely's D1 dialect takes a
 * connection lock by awaiting a promise; when that promise is created in one
 * request and awaited in another, Workers drops it ("this promise was created by
 * a request that has since ended") and the session read fails with a 500. A
 * module-level instance shares that lock across requests, so it is rebuilt here
 * instead — cheap, and the lock can no longer outlive its request.
 */
export function getAuth(env: Env): Auth {
  return build(env);
}

function build(env: Env) {
  const db = new Kysely({ dialect: new D1Dialect({ database: env.DB }) });

  return betterAuth({
    appName: "Fix Phone",
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    database: kyselyAdapter(db, { type: "sqlite" }),
    // The worker answers on its own host and on any preview host the owner opens,
    // so every exact origin has to be listed: a mismatch fails sign-in with a
    // bare 403 that reads like a device problem.
    trustedOrigins: [env.BETTER_AUTH_URL, ...(env.EXTRA_ORIGINS ?? "").split(",")]
      .map((value) => value.trim())
      .filter(Boolean),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 256,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      additionalFields: {
        deviceId: { type: "string", required: false, input: true },
      },
    },
    rateLimit: {
      enabled: env.ENVIRONMENT !== "test",
      window: 60,
      max: 30,
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    plugins: [bearer(), admin(), jwt()],
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            // sign-in endpoints drop unknown body keys, so the app also sends the
            // device as a header; sign-up still carries it in the body.
            const ctx = context as unknown as {
              body?: Record<string, unknown>;
              headers?: Headers;
            } | null;
            const fromHeader = ctx?.headers?.get("x-device-id")?.trim() ?? "";
            const fromBody = typeof ctx?.body?.deviceId === "string" ? ctx.body.deviceId.trim() : "";
            const fromSession = (session as { deviceId?: unknown }).deviceId;
            const deviceId = fromHeader || fromBody || (typeof fromSession === "string" ? fromSession.trim() : "");
            // Returning false aborts the session; the route guard answers with a
            // clean 400/403 before better-auth is reached.
            if (!deviceId) return false;

            // Device slots come from the plan; staff are exempt so the owner can
            // sign in from the dashboard and a phone at the same time.
            const [{ results }, account] = await Promise.all([
              env.DB.prepare(
                `SELECT DISTINCT "deviceId" FROM "session"
                  WHERE "userId" = ? AND "deviceId" IS NOT NULL AND "expiresAt" > ?`,
              )
                .bind(session.userId, new Date().toISOString())
                .all<{ deviceId: string }>(),
              env.DB.prepare(
                `SELECT u.role AS role,
                        (SELECT p.max_devices FROM subscriptions s JOIN plans p ON p.id = s.plan_id
                          WHERE s.user_id = u.id AND s.status = 'active'
                            AND (s.period_end IS NULL OR s.period_end > ?)
                          ORDER BY s.period_end DESC LIMIT 1) AS plan_devices
                   FROM "user" u WHERE u.id = ?`,
              )
                .bind(Date.now(), session.userId)
                .first<{ role: string | null; plan_devices: number | null }>(),
            ]);

            // The owner must always be able to reach their own panel, so staff are
            // never capped; a lockout there would also lock the recovery path.
            const staff = account?.role === "owner" || account?.role === "admin";
            if (staff) return { data: { deviceId } };
            const maxDevices = Math.max(1, account?.plan_devices ?? 1);
            const bound = (results ?? []).map((row) => row.deviceId);
            if (!deviceAllowed(maxDevices, bound, deviceId)) {
              // Newest phone wins: a reinstalled app or a replaced handset must never
              // lock the real owner out. The older session is closed instead.
              await env.DB.prepare(
                `DELETE FROM session WHERE "userId" = ? AND "deviceId" IS NOT NULL AND "deviceId" <> ?`,
              )
                .bind(session.userId, deviceId)
                .run();
            }

            return { data: { deviceId } };
          },
        },
      },
    },
  });
}


import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { admin, bearer, jwt } from "better-auth/plugins";
import { deviceAllowed } from "./lib/device-limit";
import { kyselyAdapter } from "@better-auth/kysely-adapter";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";
import type { Env } from "./env";

type Auth = ReturnType<typeof build>;

const instances = new WeakMap<D1Database, Auth>();

export function getAuth(env: Env): Auth {
  let instance = instances.get(env.DB);
  if (!instance) {
    instance = build(env);
    instances.set(env.DB, instance);
  }
  return instance;
}

function build(env: Env) {
  const db = new Kysely({ dialect: new D1Dialect({ database: env.DB }) });

  return betterAuth({
    appName: "Fix Phone",
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    database: kyselyAdapter(db, { type: "sqlite" }),
    trustedOrigins: [env.BETTER_AUTH_URL],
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
            if (!deviceId) {
              throw new APIError("BAD_REQUEST", { message: "device_id_required" });
            }

            // Device slots come from the plan; staff are exempt so the owner can
            // sign in from the dashboard and a phone at the same time.
            const [{ results }, account] = await Promise.all([
              env.DB.prepare(
                'SELECT DISTINCT "deviceId" FROM "session" WHERE "userId" = ? AND "deviceId" IS NOT NULL',
              )
                .bind(session.userId)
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

            const staff = account?.role === "owner" || account?.role === "admin";
            const maxDevices = staff ? 10 : Math.max(1, account?.plan_devices ?? 1);
            const bound = (results ?? []).map((row) => row.deviceId);
            if (!deviceAllowed(maxDevices, bound, deviceId)) {
              throw new APIError("FORBIDDEN", { message: "device_already_bound" });
            }

            return { data: { deviceId } };
          },
        },
      },
    },
  });
}


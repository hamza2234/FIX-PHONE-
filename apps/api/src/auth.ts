import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { admin, bearer, jwt } from "better-auth/plugins";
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

            // Strict binding: one phone per account regardless of plan. The owner
            // frees the device from the dashboard when a technician changes phone.
            const maxDevices = 1;
            const { results } = await env.DB.prepare(
              'SELECT DISTINCT "deviceId" FROM "session" WHERE "userId" = ? AND "deviceId" IS NOT NULL',
            )
              .bind(session.userId)
              .all<{ deviceId: string }>();

            const bound = (results ?? []).map((row) => row.deviceId);
            if (!bound.includes(deviceId) && bound.length >= maxDevices) {
              throw new APIError("FORBIDDEN", { message: "device_already_bound" });
            }

            return { data: { deviceId } };
          },
        },
      },
    },
  });
}


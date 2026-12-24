import { Hono } from "hono";
import type { Env } from "./env";
import type { QuotaPolicy, QuotaRequest } from "./lib/quota";

export const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  await next();
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "no-referrer");
  c.header("cache-control", "no-store");
});

app.get("/health", (c) => c.json({ ok: true, environment: c.env.ENVIRONMENT }));

interface ReservePayload {
  userId: string;
  day: string;
  policy: QuotaPolicy;
  request: QuotaRequest;
}

app.post("/internal/quota/reserve", async (c) => {
  if (!isInternal(c.req.header("x-internal-token"), c.env.INTERNAL_TOKEN)) {
    return c.json({ error: "forbidden" }, 403);
  }

  const payload = await c.req.json<ReservePayload>();
  if (!payload?.userId || !payload?.day || !payload?.policy || !payload?.request) {
    return c.json({ error: "invalid_payload" }, 400);
  }

  const stub = c.env.QUOTA.get(c.env.QUOTA.idFromName(payload.userId));
  const response = await stub.fetch("https://quota/reserve", {
    method: "POST",
    body: JSON.stringify({
      op: "reserve",
      day: payload.day,
      policy: payload.policy,
      request: payload.request,
    }),
  });

  return new Response(response.body, {
    status: response.status,
    headers: { "content-type": "application/json" },
  });
});

function isInternal(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  if (provided.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < provided.length; i += 1) {
    mismatch |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return mismatch === 0;
}

import { SELF, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import {
  bytesToBase64,
  encryptChunk,
  generateDek,
  importKek,
  randomBytes,
  wrapDek,
} from "../src/lib/crypto";
import { chunkObjectKey } from "../src/lib/range";

const testEnv = env as unknown as Record<string, string>;
const ORIGIN = "http://example.com";
const PASSWORD = "Sup3rSecret!pass";
const KEK = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";
const R2_KEY = "items/integration";
const PLAINTEXT = new TextEncoder().encode("Fix Phone schematic bytes for the integration test.");

let ownerToken = "";
let ownerId = "";
let userId = "";

function jsonRequest(path: string, body: unknown, token?: string) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: ORIGIN,
  };
  const deviceId = (body as { deviceId?: string }).deviceId;
  if (deviceId) headers["x-device-id"] = deviceId;
  if (token) headers.authorization = `Bearer ${token}`;
  return SELF.fetch(ORIGIN + path, { method: "POST", headers, body: JSON.stringify(body) });
}

async function signUp(email: string, deviceId: string) {
  const res = await jsonRequest("/api/auth/sign-up/email", {
    email,
    password: PASSWORD,
    name: "Test",
    deviceId,
  });
  const payload = (await res.json()) as { token?: string; user?: { id: string } };
  return { status: res.status, token: payload.token ?? "", userId: payload.user?.id ?? "" };
}

async function applySql(sqlText: string) {
  const statements = sqlText
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (const statement of statements) await env.DB.prepare(statement).run();
}

beforeAll(async () => {
  await applySql(testEnv.SQL_INIT!);
  await applySql(testEnv.SQL_CATALOG!);
  await applySql(testEnv.SQL_AUTH!);
  await applySql(testEnv.SQL_STORAGE!);
  await applySql(testEnv.SQL_BRANDS!);
  await applySql(testEnv.SQL_COMPAT_LIBRARY!);

  const owner = await signUp("owner@fixphone.test", "owner-device");
  ownerToken = owner.token;
  ownerId = owner.userId;
  await env.DB.prepare("UPDATE \"user\" SET role = 'owner' WHERE id = ?").bind(ownerId).run();

  const user = await signUp("tech@fixphone.test", "tech-device");
  userId = user.userId;
});

describe("worker end to end", () => {
  it("serves health", async () => {
    const res = await SELF.fetch(ORIGIN + "/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, environment: "test" });
  });

  it("creates accounts and returns a bearer token", () => {
    expect(ownerToken).not.toBe("");
    expect(ownerId).not.toBe("");
  });

  it("rejects a second device for a normal account", async () => {
    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "attacker-device",
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ message: "device_already_bound" });
  });

  it("lets staff sign in from an extra device", async () => {
    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "owner@fixphone.test",
      password: PASSWORD,
      deviceId: "owner-dashboard",
    });
    expect(res.status).toBe(200);
  });

  it("lets the bound device sign in again", async () => {
    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "tech-device",
    });
    expect(res.status).toBe(200);
  });

  it("blocks the catalog without a session", async () => {
    const res = await SELF.fetch(ORIGIN + "/v1/catalog/sections");
    expect(res.status).toBe(401);
  });

  it("serves the catalog with a session", async () => {
    const res = await SELF.fetch(ORIGIN + "/v1/catalog/sections", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { sections: unknown[] };
    expect(Array.isArray(body.sections)).toBe(true);
  });

  it("finds compatibilities by phone model", async () => {
    await env.DB.prepare(
      `INSERT INTO device_models (id, brand, model, created_at) VALUES ('model-hot10', 'Infinix', 'Hot 10', 0)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO parts (id, category, name, sku, created_at) VALUES ('part-bl58', 'BATTERY', 'بطارية Hot 10', 'BL-58BT', 0)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO compatibilities (part_id, model_id, fit) VALUES ('part-bl58', 'model-hot10', 'exact')`,
    ).run();

    const res = await SELF.fetch(ORIGIN + "/v1/catalog/compat/by-model?q=hot", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { models: { brand: string; model: string; parts: string }[] };
    expect(body.models[0].model).toBe("Hot 10");
    const parts = JSON.parse(body.models[0].parts) as { category: string; sku: string }[];
    expect(parts[0]).toMatchObject({ category: "BATTERY", sku: "BL-58BT" });
  });

  it("refuses the owner API to a normal user", async () => {
    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "tech-device",
    });
    const { token } = (await res.json()) as { token: string };
    const denied = await SELF.fetch(ORIGIN + "/v1/admin/overview", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(denied.status).toBe(403);
  });

  it("lets the owner read the overview", async () => {
    const res = await SELF.fetch(ORIGIN + "/v1/admin/overview", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { users: number };
    expect(body.users).toBeGreaterThanOrEqual(2);
  });

  it("streams decrypted media only to an entitled account", async () => {
    await env.DB.prepare("INSERT INTO sections (id, title, sort) VALUES ('sec_1', 'Samsung', 0)").run();
    await env.DB.prepare(
      "INSERT INTO items (id, section_id, title, r2_key, mime, bytes, chunks, created_at) VALUES ('itm_1', 'sec_1', 'Board', ?, 'image/png', ?, 1, 1)",
    )
      .bind(R2_KEY, PLAINTEXT.byteLength)
      .run();

    const dek = generateDek();
    const nonce = randomBytes(8);
    await env.CONTENT.put(chunkObjectKey(R2_KEY, 0), encryptChunk(dek, nonce, 0, PLAINTEXT));
    const wrapped = wrapDek(dek, importKek(KEK), 1);
    await env.DB.prepare(
      "INSERT INTO object_keys (item_id, kek_version, wrapped_dek, wrap_iv, file_nonce, created_at) VALUES ('itm_1', 1, ?, ?, ?, 1)",
    )
      .bind(wrapped.data, wrapped.iv, bytesToBase64(nonce))
      .run();

    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "tech-device",
    });
    const { token } = (await res.json()) as { token: string };

    const denied = await SELF.fetch(ORIGIN + "/v1/media/itm_1", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as { reason: string }).reason).toBe("no_subscription");

    await env.DB.prepare("INSERT OR IGNORE INTO plan_sections (plan_id, section_id) VALUES ('pro', 'sec_1')").run();
    await env.DB.prepare(
      "INSERT INTO subscriptions (id, user_id, plan_id, status, period_end, created_at, updated_at) VALUES ('sub_1', ?, 'pro', 'active', ?, 1, 1)",
    )
      .bind(userId, Date.now() + 86_400_000)
      .run();

    const allowed = await SELF.fetch(ORIGIN + "/v1/media/itm_1", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await allowed.arrayBuffer())).toEqual(PLAINTEXT);
  });

  it("serves a byte range from the encrypted object", async () => {
    const res = await SELF.fetch(ORIGIN + "/v1/media/itm_1", {
      headers: { authorization: `Bearer ${ownerToken}`, range: "bytes=0-9" },
    });
    expect(res.status).toBe(206);
    expect(new TextDecoder().decode(await res.arrayBuffer())).toBe("Fix Phone ");
  });
});

describe("compat library", () => {
  const call = (path: string) =>
    SELF.fetch(ORIGIN + path, { headers: { authorization: `Bearer ${ownerToken}` } });

  beforeAll(async () => {
    await env.DB.prepare(
      `INSERT INTO device_models (id, brand, model, created_at) VALUES
         ('cbt-a52', 'Samsung', 'Galaxy A52C', 0),
         ('cbt-a53', 'Samsung', 'Galaxy A53C', 0),
         ('cbt-hot', 'Infinix', 'Hot 30i', 0)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO parts (id, category, name, sku, created_at)
       VALUES ('cbt-lcd', 'LCD', 'شاشة مشتركة', 'SM-LCD-1', 0)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO compatibilities (part_id, model_id, fit) VALUES
         ('cbt-lcd', 'cbt-a52', 'exact'),
         ('cbt-lcd', 'cbt-a53', 'compatible')`,
    ).run();
  });

  it("lists brands that own device models", async () => {
    const res = await call("/v1/catalog/compat/brands");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { brands: { brand: string; models: number }[] };
    const samsung = body.brands.find((b) => b.brand === "Samsung");
    expect(samsung).toBeTruthy();
    expect(Number(samsung!.models)).toBeGreaterThan(1);
  });

  it("lists the devices of one brand with their compat counts", async () => {
    const res = await call("/v1/catalog/compat/devices?brand=Samsung");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { devices: { id: string; parts: number }[] };
    const a52 = body.devices.find((d) => d.id === "cbt-a52");
    expect(a52).toBeTruthy();
    expect(Number(a52!.parts)).toBe(1);
  });

  it("returns the overlapping devices for every compatible part of a phone", async () => {
    const res = await call("/v1/catalog/compat/device?id=cbt-a52");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      model: { model: string };
      parts: { category: string; name: string; others: string }[];
    };
    expect(body.model.model).toBe("Galaxy A52C");
    expect(body.parts.length).toBe(1);
    expect(body.parts[0].category).toBe("LCD");
    const others = JSON.parse(body.parts[0].others) as { model: string }[];
    expect(others.map((m) => m.model)).toContain("Galaxy A53C");
  });

  it("counts the compatibility types available for a brand", async () => {
    const res = await call("/v1/catalog/compat/types?brand=Samsung");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { types: { category: string; parts: number }[] };
    const lcd = body.types.find((t) => t.category === "LCD");
    expect(lcd).toBeTruthy();
    expect(Number(lcd!.parts)).toBeGreaterThan(0);
  });

  it("returns one row per part carrying every compatible model", async () => {
    const res = await call("/v1/catalog/compat/rows?brand=Samsung&category=LCD&q=a53");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      rows: { name: string; matched: number; models: { model: string; hit: number }[] }[];
    };
    expect(body.rows.length).toBe(1);
    const row = body.rows[0];
    expect(row.matched).toBeGreaterThan(0);
    expect(row.models.map((m) => m.model)).toEqual(
      expect.arrayContaining(["Galaxy A52C", "Galaxy A53C"]),
    );
    expect(row.models.find((m) => m.model === "Galaxy A53C")!.hit).toBe(1);
  });

  it("drops rows whose models do not match the query", async () => {
    const res = await call("/v1/catalog/compat/rows?brand=Samsung&category=LCD&q=hot%2030");
    const body = (await res.json()) as { rows: unknown[] };
    expect(body.rows.length).toBe(0);
  });

  it("serves the compat library brands with their member brands", async () => {
    const res = await call("/v1/catalog/compat/library/brands");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      brands: { key: string; label: string; rows: number; members: string[] }[];
    };
    const xiaomi = body.brands.find((b) => b.key === "xiaomi");
    expect(xiaomi?.label).toBe("Xiaomi");
    expect(xiaomi?.members).toEqual(["Redmi", "Poco"]);
    expect(Number(xiaomi?.rows)).toBeGreaterThan(0);
  });

  it("lists the component types a brand carries", async () => {
    const res = await call("/v1/catalog/compat/library/types?brand=infinix");
    const body = (await res.json()) as { types: { type: string; rows: number }[] };
    expect(body.types.map((t) => t.type)).toEqual(
      expect.arrayContaining(["SCREEN", "BATTERY", "GLASS"]),
    );
  });

  it("returns the whole pool of one brand and type", async () => {
    const res = await call("/v1/catalog/compat/library/pool?brand=infinix&type=SCREEN");
    const body = (await res.json()) as {
      total: number;
      rows: { id: string; type: string; models: string[] }[];
    };
    expect(body.rows.length).toBe(body.total);
    expect(body.total).toBeGreaterThan(50);
    expect(body.rows.every((r) => r.type === "SCREEN")).toBe(true);
    expect(Array.isArray(body.rows[0].models)).toBe(true);
  });

  it("ranks compat rows by the same strict rules the app uses", async () => {
    const res = await call("/v1/catalog/compat/library/search?brand=infinix&type=SCREEN&q=smart%205");
    const body = (await res.json()) as { rows: { models: string[] }[] };
    expect(body.rows.length).toBeGreaterThan(0);
    // every returned row must carry a model that starts a word with "smart 5"
    for (const row of body.rows) {
      expect(row.models.some((m) => /smart 5/i.test(m))).toBe(true);
    }
    const tooShort = await call("/v1/catalog/compat/library/search?brand=infinix&type=SCREEN&q=s");
    expect(((await tooShort.json()) as { rows: unknown[] }).rows).toEqual([]);
  });

  it("rejects an unknown device id", async () => {
    const res = await call("/v1/catalog/compat/device?id=nope");
    expect(res.status).toBe(404);
  });
});

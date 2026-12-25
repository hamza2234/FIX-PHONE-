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

const MODEL_FIXTURES = [
  {
    id: "INFINIX_Infinix_Hot_10_Lite",
    model: "Infinix Hot 10 Lite",
    searchText: "infinix infinix hot 10 lite hot 10 infinix lite",
    data: {
      id: "INFINIX_Infinix_Hot_10_Lite",
      brand: "INFINIX",
      model: "Infinix Hot 10 Lite",
      battery: [
        {
          title: "BL-49FX",
          extra: "5000 mAh - BL (Infinix)",
          compat: [
            { brand: "INFINIX", model: "Infinix Hot 9" },
            { brand: "INFINIX", model: "Infinix Smart 5" },
          ],
        },
      ],
      lcd: [
        {
          panel: "Tecno Spark 6 Go",
          compat: [{ brand: "INFINIX", model: "Infinix Smart 5" }],
        },
      ],
      ic: [],
      flex: [],
      cover: [],
    },
  },
  {
    id: "XIAOMI_Xiaomi_Redmi_9A",
    model: "Xiaomi Redmi 9A",
    searchText: "xiaomi xiaomi redmi 9a redmi 9a",
    data: {
      id: "XIAOMI_Xiaomi_Redmi_9A",
      brand: "XIAOMI",
      model: "Xiaomi Redmi 9A",
      battery: [],
      lcd: [{ panel: "Poco C3", compat: [{ brand: "XIAOMI", model: "Redmi 9C" }] }],
      ic: [],
      flex: [],
      cover: [],
    },
  },
];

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
  await applySql(testEnv.SQL_COMPAT_EDITS!);
  await applySql(testEnv.SQL_COMPAT_SUBS!);
  await applySql(testEnv.SQL_COMPAT_JUNK!);
  await applySql(testEnv.SQL_COMPAT_EXTRA_BRANDS!);
  await applySql(testEnv.SQL_DEVICE_BINDING!);
  await applySql(testEnv.SQL_APP_CONFIG!);
  await applySql(testEnv.SQL_SIGNUP_GUARDS!);
  await applySql(testEnv.SQL_SAME_PHONE!);
  await applySql(testEnv.SQL_REQUEST_BUCKETS!);
  await applySql(testEnv.SQL_USER_COUNTRY!);
  await applySql(`CREATE TABLE compat_model_docs (id TEXT PRIMARY KEY, brand TEXT NOT NULL, model TEXT NOT NULL,
    search_text TEXT NOT NULL, data TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0)`);
  for (const doc of MODEL_FIXTURES) {
    await applySql(
      `INSERT INTO compat_model_docs (id, brand, model, search_text, data, sort) VALUES ('${doc.id}',
       'INFINIX', '${doc.model}', '${doc.searchText}', '${JSON.stringify(doc.data).replace(/'/g, "''")}', 0)`,
    );
  }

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

  // It must always answer with something: an empty build would make the app
  // compare undefined against undefined and never notice a deploy.
  it("names the deployed build", async () => {
    const res = await SELF.fetch(ORIGIN + "/v1/app/build");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { build: string };
    expect(typeof body.build).toBe("string");
    expect(body.build.length).toBeGreaterThan(0);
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
    expect(await res.json()).toMatchObject({ code: "device_already_bound" });
  });

  it("keeps the lock even after the old session expires", async () => {
    await env.DB.prepare('UPDATE "session" SET "expiresAt" = ? WHERE "userId" = ?')
      .bind(new Date(Date.now() - 1000).toISOString(), userId)
      .run();

    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "attacker-device",
    });
    expect(res.status).toBe(403);

    const bound = await env.DB.prepare("SELECT device_id FROM device_bindings WHERE user_id = ?")
      .bind(userId)
      .first<{ device_id: string }>();
    expect(bound?.device_id).toBe("tech-device");

    await env.DB.prepare('UPDATE "session" SET "expiresAt" = ? WHERE "userId" = ?')
      .bind(new Date(Date.now() + 86400000).toISOString(), userId)
      .run();
  });

  it("does not leak a session to the refused phone", async () => {
    const sessions = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM "session" WHERE "userId" = ? AND "deviceId" = ?',
    )
      .bind(userId, "attacker-device")
      .first<{ n: number }>();
    expect(sessions?.n).toBe(0);
  });

  it("refuses a second account from a browser id on the same handset", async () => {
    const post = (deviceId: string, fp: string, email: string) =>
      SELF.fetch(ORIGIN + "/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ORIGIN,
          "x-device-id": deviceId,
          "x-device-fp": fp,
          "cf-connecting-ip": "198.51.100.7",
        },
        body: JSON.stringify({ email, password: PASSWORD, name: "Test" }),
      });

    const first = await post("dev-fp-first", "aaaaaaaaaaaaaaaa", "0771000001@phone.local");
    expect(first.status).toBe(200);

    // Cleared app storage: new id, same phone, same connection. The account is
    // allowed, the free trial is not.
    const again = await post("dev-fp-second", "aaaaaaaaaaaaaaaa", "0771000002@phone.local");
    expect(again.status).toBe(200);
    const second = await env.DB.prepare(
      `SELECT s.plan_id FROM subscriptions s JOIN "user" u ON u.id = s.user_id
        WHERE lower(u.email) = '0771000002@phone.local'`,
    ).first<{ plan_id: string }>();
    expect(second).toBeNull();

    // A different handset behind the same address keeps its own right to sign up.
    const other = await post("dev-fp-third", "bbbbbbbbbbbbbbbb", "0771000003@phone.local");
    expect(other.status).toBe(200);
    const third = await env.DB.prepare(
      `SELECT s.plan_id FROM subscriptions s JOIN "user" u ON u.id = s.user_id
        WHERE lower(u.email) = '0771000003@phone.local'`,
    ).first<{ plan_id: string }>();
    expect(third?.plan_id).toBe("trial");
  });

  it("stores the country the number was registered with", async () => {
    // Its own address, so the sign-up budget every test shares is untouched.
    const post = (deviceId: string, email: string, country: string) =>
      SELF.fetch(ORIGIN + "/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ORIGIN,
          "x-device-id": deviceId,
          "cf-connecting-ip": "203.0.113.9",
        },
        body: JSON.stringify({ email, password: PASSWORD, name: "Abroad", country }),
      });

    const res = await post("abroad-device", "9647701234567@phone.local", "iq");
    expect(res.status).toBe(200);
    const row = await env.DB.prepare('SELECT country FROM "user" WHERE lower(email) = ?')
      .bind("9647701234567@phone.local")
      .first<{ country: string | null }>();
    expect(row?.country).toBe("IQ");

    // A value that is not a country code is dropped, not stored half-written.
    const junk = await post("abroad-device-2", "9647701234568@phone.local", "Iraq");
    expect(junk.status).toBe(200);
    const other = await env.DB.prepare('SELECT country FROM "user" WHERE lower(email) = ?')
      .bind("9647701234568@phone.local")
      .first<{ country: string | null }>();
    expect(other?.country).toBeNull();
  });

  it("lets that handset sign in and moves the binding to its new id", async () => {
    const res = await SELF.fetch(ORIGIN + "/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "x-device-id": "dev-fp-second",
        "x-device-fp": "aaaaaaaaaaaaaaaa",
        "cf-connecting-ip": "198.51.100.7",
      },
      body: JSON.stringify({ email: "0771000001@phone.local", password: PASSWORD }),
    });
    expect(res.status).toBe(200);

    const bound = await env.DB.prepare(
      `SELECT b.device_id FROM device_bindings b JOIN "user" u ON u.id = b.user_id
        WHERE lower(u.email) = '0771000001@phone.local'`,
    ).first<{ device_id: string }>();
    expect(bound?.device_id).toBe("dev-fp-second");
  });

  it("keeps the account and the trial after a reinstall (same device id)", async () => {
    const before = await env.DB.prepare(
      "SELECT plan_id, period_end FROM subscriptions WHERE user_id = ?",
    )
      .bind(userId)
      .first<{ plan_id: string; period_end: number }>();

    const accountsBefore = await env.DB.prepare('SELECT COUNT(*) AS n FROM "user"').first<{ n: number }>();

    // A reinstall presents the same Android-derived id: sign-in must work and
    // must not produce a second account.
    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "tech-device",
    });
    expect(res.status).toBe(200);

    const after = await env.DB.prepare(
      "SELECT plan_id, period_end FROM subscriptions WHERE user_id = ?",
    )
      .bind(userId)
      .first<{ plan_id: string; period_end: number }>();
    expect(after?.plan_id).toBe(before?.plan_id);
    expect(after?.period_end).toBe(before?.period_end);

    const accountsAfter = await env.DB.prepare('SELECT COUNT(*) AS n FROM "user"').first<{ n: number }>();
    expect(accountsAfter?.n).toBe(accountsBefore?.n);
  });

  it("refuses a second account on a phone that already holds one", async () => {
    const res = await jsonRequest("/api/auth/sign-up/email", {
      email: "second@fixphone.test",
      password: PASSWORD,
      name: "Second",
      deviceId: "tech-device",
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "device_claimed" });
  });

  it("keeps the phone claimed when the account is banned", async () => {
    const admin = await jsonRequest(
      `/v1/admin/users/${userId}/ban`,
      { reason: "test" },
      ownerToken,
    );
    expect(admin.status).toBe(200);

    const still = await env.DB.prepare("SELECT device_id FROM device_bindings WHERE user_id = ?")
      .bind(userId)
      .first<{ device_id: string }>();
    expect(still?.device_id).toBe("tech-device");

    const claim = await SELF.fetch(ORIGIN + "/v1/device/check?device=tech-device");
    expect(await claim.json()).toMatchObject({ claimed: true, blocked: true });

    const unban = await jsonRequest(`/v1/admin/users/${userId}/unban`, {}, ownerToken);
    expect(unban.status).toBe(200);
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

    // Sign-up hands out a trial, so strip it: this case is "nothing at all",
    // which must be reported differently from "your plan lacks this section".
    await env.DB.prepare("DELETE FROM subscriptions WHERE user_id = ?").bind(userId).run();

    const denied = await SELF.fetch(ORIGIN + "/v1/media/itm_1", {
      headers: { authorization: `Bearer ${token}`, "x-device-id": "tech-device" },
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
      headers: { authorization: `Bearer ${token}`, "x-device-id": "tech-device" },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await allowed.arrayBuffer())).toEqual(PLAINTEXT);
  });

  it("refuses a stolen token replayed from another phone", async () => {
    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "tech-device",
    });
    const { token } = (await res.json()) as { token: string };

    const replayed = await SELF.fetch(ORIGIN + "/v1/catalog/sections", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(replayed.status).toBe(403);
    expect(await replayed.json()).toMatchObject({ error: "device_mismatch" });

    const wrong = await SELF.fetch(ORIGIN + "/v1/catalog/sections", {
      headers: { authorization: `Bearer ${token}`, "x-device-id": "someone-else" },
    });
    expect(wrong.status).toBe(403);
  });

  it("does not ban an expired subscriber who taps a few files", async () => {
    const active = await env.DB.prepare("SELECT period_end FROM subscriptions WHERE user_id = ?")
      .bind(userId)
      .first<{ period_end: number }>();
    await env.DB.prepare("UPDATE subscriptions SET period_end = ? WHERE user_id = ?")
      .bind(Date.now() - 86_400_000, userId)
      .run();

    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "tech-device",
    });
    const { token } = (await res.json()) as { token: string };

    for (let i = 0; i < 6; i += 1) {
      const denied = await SELF.fetch(ORIGIN + "/v1/media/itm_1", {
        headers: { authorization: `Bearer ${token}`, "x-device-id": "tech-device" },
      });
      expect(denied.status).toBe(403);
      expect(((await denied.json()) as { reason: string }).reason).toBe("no_subscription");
    }

    // The denials are logged, but they are not the abuse signal.
    for (let i = 0; i < 20; i += 1) {
      const banned = await env.DB.prepare('SELECT banned FROM "user" WHERE id = ?')
        .bind(userId)
        .first<{ banned: number | null }>();
      if (banned?.banned) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const account = await env.DB.prepare('SELECT banned FROM "user" WHERE id = ?')
      .bind(userId)
      .first<{ banned: number | null }>();
    expect(account?.banned).toBe(0);

    await env.DB.prepare("UPDATE subscriptions SET period_end = ? WHERE user_id = ?")
      .bind(active?.period_end ?? Date.now() + 86_400_000, userId)
      .run();
  });

  it("meters full library snapshots per account", async () => {
    const now = Date.now();
    for (let i = 0; i < 4; i += 1) {
      await env.DB.prepare(
        "INSERT INTO access_events (user_id, item_id, action, reason, bytes, sid, ip, ts) VALUES (?, '', 'view', 'snapshot', 0, '', NULL, ?)",
      )
        .bind(userId, now)
        .run();
    }

    const res = await jsonRequest("/api/auth/sign-in/email", {
      email: "tech@fixphone.test",
      password: PASSWORD,
      deviceId: "tech-device",
    });
    const { token } = (await res.json()) as { token: string };

    const denied = await SELF.fetch(ORIGIN + "/v1/catalog/compat/snapshot", {
      headers: { authorization: `Bearer ${token}`, "x-device-id": "tech-device" },
    });
    expect(denied.status).toBe(429);
    expect(await denied.json()).toMatchObject({ error: "quota_exceeded", reason: "snapshot" });

    const staff = await SELF.fetch(ORIGIN + "/v1/catalog/compat/snapshot", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(staff.status).toBe(200);
  });

  it("hands the phone the rows, the model docs and the brand table", async () => {
    // The app searches its own copy, so the snapshot must carry every table the
    // matcher reads; a missing one would send it back to the server per keystroke.
    const res = await SELF.fetch(ORIGIN + "/v1/catalog/compat/snapshot?v=", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ rows: unknown[]; docs: unknown[]; brand_rows: unknown[] }>();
    expect(body.rows.length).toBeGreaterThan(0);
    expect(body.docs.length).toBeGreaterThan(0);
    expect(body.brand_rows.length).toBeGreaterThan(0);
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

  it("serves the compat library brands with their row counts", async () => {
    const res = await call("/v1/catalog/compat/library/brands");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      brands: { key: string; label: string; rows: number; kind: string }[];
    };
    const xiaomi = body.brands.find((b) => b.key === "xiaomi");
    expect(xiaomi?.label).toBe("Xiaomi");
    expect(xiaomi?.kind).toBe("base");
    expect(Number(xiaomi?.rows)).toBeGreaterThan(0);
    const redmi = body.brands.find((b) => b.key === "redmi");
    expect(redmi?.kind).toBe("virtual");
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

  it("lists one entry per model with its part breakdown", async () => {
    const res = await call("/v1/catalog/compat/models?q=redmi%209a");
    const body = (await res.json()) as { models: { id: string; model: string; parts: number }[] };
    expect(body.models.length).toBeGreaterThan(0);
    const keys = body.models.map((m) => m.model.toLowerCase().replace(/[^a-z0-9]/g, ""));
    expect(new Set(keys).size).toBe(keys.length);
    expect(body.models[0].parts).toBeGreaterThan(0);
  });

  it("lists every model of a brand without a search query", async () => {
    const res = await call("/v1/catalog/compat/models?brand=infinix&limit=200");
    const body = (await res.json()) as {
      models: { id: string; model: string; parts: number; counts: Record<string, number> }[];
    };
    expect(res.status).toBe(200);
    expect(body.models.length).toBeGreaterThan(0);
    expect(body.models.some((m) => m.model.toLowerCase().indexOf("infinix") >= 0)).toBe(true);
    expect(Object.keys(body.models[0].counts)).toEqual(["lcd", "battery", "ic", "flex", "cover"]);
  });

  it("counts the models that carry each kind of part", async () => {
    const res = await call("/v1/catalog/compat/model-types?brand=infinix");
    const body = (await res.json()) as { total: number; types: { type: string; models: number }[] };
    expect(res.status).toBe(200);
    expect(body.total).toBeGreaterThan(0);
    expect(body.types.length).toBeGreaterThan(0);
    expect(body.types.every((t) => t.models > 0 && t.models <= body.total)).toBe(true);
  });

  it("states a model count per brand, not just a row count", async () => {
    const res = await call("/v1/catalog/compat/library/brands");
    const body = (await res.json()) as { brands: { key: string; models: number }[] };
    const infinix = body.brands.filter((b) => b.key === "infinix")[0];
    expect(infinix.models).toBeGreaterThan(0);
    expect(body.brands.map((b) => b.key)).toEqual(expect.arrayContaining(["lenovo", "lg"]));
  });

  it("searches both compat sources and returns complete rows", async () => {
    const res = await call("/v1/catalog/compat/search-rows?q=infinix%20hot%2010");
    const body = (await res.json()) as {
      rows: { kind: string; models: { model: string }[]; source: string }[];
    };
    expect(res.status).toBe(200);
    expect(body.rows.length).toBeGreaterThan(0);
    expect(body.rows.every((r) => r.models.length > 0)).toBe(true);
    expect(body.rows.some((r) => r.models.length > 1)).toBe(true);
    expect(body.rows.some((r) => r.source === "doc")).toBe(true);
  });

  it("ranks search results by closeness and states each score", async () => {
    const res = await call("/v1/catalog/compat/search-rows?q=" + encodeURIComponent("infinix hot 10 lite"));
    const body = (await res.json()) as {
      total: number;
      rows: { kind: string; score: number; hit: string; models: { model: string }[] }[];
    };
    expect(res.status).toBe(200);
    expect(body.rows.length).toBeGreaterThan(0);
    // Highest score first, and an exact model name reads 100.
    const scores = body.rows.map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(body.rows[0].score).toBe(100);
    expect(body.rows[0].hit.toLowerCase()).toContain("hot 10 lite");
    // A partial query still ranks, but never above an exact hit.
    const loose = (await (
      await call("/v1/catalog/compat/search-rows?q=" + encodeURIComponent("infinix hot"))
    ).json()) as { rows: { score: number }[] };
    expect(loose.rows.length).toBeGreaterThan(0);
    expect(Math.max(...loose.rows.map((r) => r.score))).toBeLessThanOrEqual(100);
    expect(loose.rows.every((r) => r.score > 0)).toBe(true);
  });

  it("puts screens first when two results are equally close", async () => {
    const res = await call("/v1/catalog/compat/search-rows?q=" + encodeURIComponent("hot 9"));
    const body = (await res.json()) as { rows: { kind: string; score: number }[] };
    const top = body.rows[0].score;
    const firstKind = body.rows[0].kind.toUpperCase();
    const sameScore = body.rows.filter((r) => r.score === top);
    expect(["LCD", "SCREEN", "GLASS", "TOUCH", "INCASSABLE"]).toContain(firstKind);
    expect(sameScore[0].kind.toUpperCase()).toBe(firstKind);
  });

  it("files a phone that only the part rows know under its brand", async () => {
    const res = await call("/v1/catalog/compat/models?brand=infinix&limit=400");
    const body = (await res.json()) as {
      models: { id: string; model: string; rows: number; parts: number }[];
    };
    expect(res.status).toBe(200);
    const known = body.models.filter((m) => !m.id);
    expect(known.length).toBeGreaterThan(0);
    expect(known.every((m) => m.rows > 0 && m.parts > 0)).toBe(true);
    // "hot 9 play" sits inside an infinix part row and has no model doc.
    const hit = known.find((m) => m.model.toLowerCase().replace(/\s+/g, " ") === "hot 9 play");
    expect(hit).toBeTruthy();
  });

  it("finds that phone when searching inside the brand", async () => {
    const res = await call(
      "/v1/catalog/compat/search-rows?brand=infinix&q=" + encodeURIComponent("hot 9 play"),
    );
    const body = (await res.json()) as { rows: { models: { model: string }[] }[] };
    expect(res.status).toBe(200);
    expect(body.rows.length).toBeGreaterThan(0);
    expect(
      body.rows.some((r) => r.models.some((m) => m.model.toLowerCase().includes("hot 9 play"))),
    ).toBe(true);
  });

  it("keeps a row that carries no brand when searching inside a brand", async () => {
    await env.DB.prepare(
      `INSERT OR REPLACE INTO compat_rows (id, brand, type, sub, models, sort)
       VALUES ('cbt-nobrand', '', 'SCREEN', 'شاشة مشتركة بلا شركة', '["Zztr Phone 9X", "Zztr Phone 9X Pro"]', 9999)`,
    ).run();
    const res = await call(
      "/v1/catalog/compat/search-rows?brand=infinix&q=" + encodeURIComponent("zztr phone 9x"),
    );
    const body = (await res.json()) as { rows: { models: { model: string }[] }[] };
    expect(res.status).toBe(200);
    // Scoping to a brand must not hide a row that belongs to no brand.
    const hit = body.rows.filter((r) => r.models.some((m) => /zztr/i.test(m.model)));
    expect(hit.length).toBe(1);
    expect(hit[0].models.map((m) => m.model)).toContain("Zztr Phone 9X Pro");
  });

  it("shows each row with exactly the phones it stores", async () => {
    await env.DB.prepare(
      `INSERT OR REPLACE INTO compat_rows (id, brand, type, sub, models, sort) VALUES
         ('cbt-long', 'itel', 'SCREEN', 'شاشة مدمجة', '["hot 30i", "smart 7", "smart 7 plus", "pop 7"]', 9990),
         ('cbt-short', 'infinix', 'SCREEN', 'شاشة قصيرة', '["INFINIX HOT 30 I", "INFINIX SMART 7 PLUS"]', 9991)`,
    ).run();
    const res = await call("/v1/catalog/compat/search-rows?q=" + encodeURIComponent("smart 7 plus"));
    const body = (await res.json()) as {
      rows: { title: string; models: { model: string }[] }[];
    };
    expect(res.status).toBe(200);
    const long = body.rows.filter((r) => r.title === "شاشة مدمجة")[0];
    const short = body.rows.filter((r) => r.title === "شاشة قصيرة")[0];
    // Two rows in the library stay two rows: no phones are copied between them.
    expect(long.models.map((m) => m.model)).toEqual(["hot 30i", "smart 7", "smart 7 plus", "pop 7"]);
    expect(short.models.map((m) => m.model)).toEqual(["INFINIX HOT 30 I", "INFINIX SMART 7 PLUS"]);
  });

  it("counts every brand exactly like its model list", async () => {
    const grid = (await (await call("/v1/catalog/compat/library/brands")).json()) as {
      brands: { key: string; models: number; docs: number; rowOnly: number }[];
    };
    for (const brand of grid.brands) {
      const list = (await (
        await call(`/v1/catalog/compat/models?brand=${brand.key}&limit=800`)
      ).json()) as { total: number };
      expect({ brand: brand.key, total: list.total }).toEqual({ brand: brand.key, total: brand.models });
      expect(brand.docs + brand.rowOnly).toBe(brand.models);
    }
  });

  it("opens a model page by name with the part rows that list it", async () => {
    const res = await call("/v1/catalog/compat/model?name=" + encodeURIComponent("Infinix Hot 10"));
    const body = (await res.json()) as { model: string; parts: { kind: string; models: { model: string }[] }[] };
    expect(res.status).toBe(200);
    expect(body.model.toLowerCase()).toContain("infinix hot 10");
    expect(body.parts.length).toBeGreaterThan(0);
  });

  it("shows the long part row on a model page even when another brand files it", async () => {
    const res = await call("/v1/catalog/compat/model?name=" + encodeURIComponent("Infinix Smart 7"));
    const body = (await res.json()) as {
      parts: { kind: string; models: { model: string }[] }[];
    };
    expect(res.status).toBe(200);
    // The library files the long Smart 7 screen row under itel; the page must list it.
    const screens = body.parts.filter((p) => p.kind === "SCREEN");
    expect(screens.length).toBeGreaterThan(0);
    const long = screens.filter((p) => p.models.length > 10);
    expect(long.length).toBeGreaterThan(0);
    expect(long[0].models.some((m) => /smart 7/i.test(m.model))).toBe(true);
  });

  it("returns every part of a model with all phones it fits", async () => {
    const list = (await (await call("/v1/catalog/compat/models?q=infinix%20hot%2010")).json()) as {
      models: { id: string; model: string }[];
    };
    const target = list.models[0];
    const res = await call("/v1/catalog/compat/model?id=" + encodeURIComponent(target.id));
    const body = (await res.json()) as {
      model: string;
      parts: { kind: string; title: string; models: { model: string }[] }[];
    };
    expect(body.parts.length).toBeGreaterThan(0);
    const kinds = body.parts.map((p) => p.kind);
    expect(kinds.every((k) =>
      ["LCD", "BATTERY", "IC", "FLEX", "COVER", "SCREEN", "GLASS", "INCASSABLE"].includes(k),
    )).toBe(true);
    const first = body.parts[0];
    expect(first.models.length).toBeGreaterThan(0);
    expect(first.models.every((m) => m.model.length > 0)).toBe(true);
  });

  it("keeps scraped aliases out of the compat rows", async () => {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) n FROM compat_rows WHERE models LIKE '%"model:%'`,
    ).first<{ n: number }>();
    expect(Number(row?.n ?? 0)).toBe(0);
  });

  it("applies the owner's corrections on top of the imported rows", async () => {
    const row = await env.DB.prepare("SELECT models FROM compat_rows WHERE id = 'b_01xiaomi_806'")
      .first<{ models: string }>();
    expect(JSON.parse(row!.models)).toEqual(["note 10 4g", "note 10s", "poco m5s", "poco m4 pro"]);
    const gone = await env.DB.prepare("SELECT COUNT(*) n FROM compat_rows WHERE id = 'b_01xiaomi_722'")
      .first<{ n: number }>();
    expect(Number(gone?.n ?? 0)).toBe(0);
  });

  it("keeps sub-brand rows out of the parent brand and inside the sub-brand", async () => {
    const all = (await (await call("/v1/catalog/compat/library/pool?brand=xiaomi")).json()) as {
      rows: { models: string[] }[];
    };
    expect(all.rows.length).toBeGreaterThan(0);
    expect(all.rows.some((r) => r.models.some((m) => /redmi|poco/i.test(m)))).toBe(false);

    const redmi = (await (await call("/v1/catalog/compat/library/pool?brand=redmi")).json()) as {
      rows: { models: string[] }[];
    };
    expect(redmi.rows.length).toBeGreaterThan(0);
    expect(redmi.rows.every((r) => r.models.some((m) => /redmi/i.test(m)))).toBe(true);
  });

  it("searches across every brand when no brand is given", async () => {
    const res = await call("/v1/catalog/compat/library/search?q=smart%207");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { total: number; rows: { id: string }[] };
    expect(body.total).toBe(body.rows.length);
  });

  it("lists the grouped brands the app shows", async () => {
    const body = (await (await call("/v1/catalog/compat/library/brands")).json()) as {
      brands: { key: string; kind: string }[];
      groups: { key: string; refs: string[] }[];
    };
    const keys = body.brands.map((b) => b.key);
    for (const key of ["redmi", "poco", "oppo", "honor", "iqoo", "tecno"]) expect(keys).toContain(key);
    expect(body.groups.find((g) => g.key === "xiaomi")?.refs).toEqual(["xiaomi", "redmi", "poco"]);
    expect(body.groups.find((g) => g.key === "infinix")?.refs).toEqual(["infinix", "tecno"]);
  });

  it("rejects an unknown device id", async () => {
    const res = await call("/v1/catalog/compat/device?id=nope");
    expect(res.status).toBe(404);
  });
});

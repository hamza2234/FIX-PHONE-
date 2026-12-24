import { describe, expect, it } from "vitest";
import { bytesToBase64, randomBytes } from "../src/lib/crypto";
import { importJwtKey, signJwt, verifyJwt } from "../src/lib/jwt";

const newKey = () => importJwtKey(bytesToBase64(randomBytes(32)));

describe("jwt", () => {
  it("round-trips claims", async () => {
    const key = await newKey();
    const token = await signJwt({ sub: "u1", sid: "s1", role: "user", ttlSeconds: 60 }, key);
    const claims = await verifyJwt(token, key);

    expect(claims).not.toBeNull();
    expect(claims?.sub).toBe("u1");
    expect(claims?.sid).toBe("s1");
    expect(claims?.role).toBe("user");
  });

  it("rejects an expired token", async () => {
    const key = await newKey();
    const past = Date.now() - 120_000;
    const token = await signJwt({ sub: "u1", sid: "s1", role: "user", ttlSeconds: 60 }, key, past);

    expect(await verifyJwt(token, key)).toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const key = await newKey();
    const token = await signJwt({ sub: "u1", sid: "s1", role: "user", ttlSeconds: 60 }, key);
    const [header, , signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "u1", sid: "s1", role: "admin", iat: 1, exp: 9e9 }))
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    expect(await verifyJwt(`${header}.${forged}.${signature}`, key)).toBeNull();
  });

  it("rejects a token signed by another key", async () => {
    const token = await signJwt({ sub: "u1", sid: "s1", role: "user", ttlSeconds: 60 }, await newKey());
    expect(await verifyJwt(token, await newKey())).toBeNull();
  });

  it("rejects malformed tokens", async () => {
    const key = await newKey();
    for (const token of ["", "a.b", "a.b.c.d", "not-a-token"]) {
      expect(await verifyJwt(token, key)).toBeNull();
    }
  });
});

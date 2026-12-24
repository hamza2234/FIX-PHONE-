import { describe, expect, it } from "vitest";
import {
  blindIndex,
  bytesToBase64,
  chunkCount,
  chunkIndexOf,
  chunkNonce,
  decryptChunk,
  encryptChunk,
  generateDek,
  importBlindIndexKey,
  importKek,
  randomBytes,
  unwrapDek,
  wrapDek,
} from "../src/lib/crypto";

const kekBytes = () => bytesToBase64(randomBytes(32));

describe("envelope encryption", () => {
  it("round-trips a chunk", async () => {
    const dek = await generateDek();
    const nonce = randomBytes(8);
    const plaintext = randomBytes(4096);

    const ciphertext = await encryptChunk(dek, nonce, 3, plaintext);
    expect(ciphertext.byteLength).toBe(plaintext.byteLength + 16);

    const decrypted = await decryptChunk(dek, nonce, 3, ciphertext);
    expect(Array.from(decrypted)).toEqual(Array.from(plaintext));
  });

  it("rejects a chunk decrypted with the wrong index", async () => {
    const dek = await generateDek();
    const nonce = randomBytes(8);
    const ciphertext = await encryptChunk(dek, nonce, 0, randomBytes(64));

    await expect(decryptChunk(dek, nonce, 1, ciphertext)).rejects.toThrow();
  });

  it("rejects tampered ciphertext", async () => {
    const dek = await generateDek();
    const nonce = randomBytes(8);
    const ciphertext = await encryptChunk(dek, nonce, 0, randomBytes(64));
    ciphertext[0] = (ciphertext[0] ?? 0) ^ 0xff;

    await expect(decryptChunk(dek, nonce, 0, ciphertext)).rejects.toThrow();
  });

  it("wraps and unwraps the DEK with the KEK", async () => {
    const kek = await importKek(kekBytes());
    const dek = await generateDek();
    const nonce = randomBytes(8);
    const plaintext = randomBytes(1024);
    const ciphertext = await encryptChunk(dek, nonce, 0, plaintext);

    const wrapped = await wrapDek(dek, kek, 2);
    expect(wrapped.kekVersion).toBe(2);

    const restored = await unwrapDek(wrapped, kek);
    const decrypted = await decryptChunk(restored, nonce, 0, ciphertext);
    expect(Array.from(decrypted)).toEqual(Array.from(plaintext));
  });

  it("cannot unwrap with a different KEK", async () => {
    const kek = await importKek(kekBytes());
    const otherKek = await importKek(kekBytes());
    const wrapped = await wrapDek(await generateDek(), kek, 1);

    await expect(unwrapDek(wrapped, otherKek)).rejects.toThrow();
  });

  it("rejects a KEK that is not 32 bytes", async () => {
    await expect(importKek(bytesToBase64(randomBytes(16)))).rejects.toThrow();
  });
});

describe("chunk nonces", () => {
  it("derives distinct nonces per chunk index", () => {
    const nonce = randomBytes(8);
    const a = chunkNonce(nonce, 0);
    const b = chunkNonce(nonce, 1);
    expect(Array.from(a)).not.toEqual(Array.from(b));
    expect(Array.from(a)).toEqual(Array.from(chunkNonce(nonce, 0)));
    expect(a.byteLength).toBe(12);
  });

  it("rejects an oversized prefix or index", () => {
    expect(() => chunkNonce(randomBytes(7), 0)).toThrow();
    expect(() => chunkNonce(randomBytes(8), -1)).toThrow();
    expect(() => chunkNonce(randomBytes(8), 2 ** 32)).toThrow();
  });
});

describe("chunk math", () => {
  it("counts chunks for boundary sizes", () => {
    expect(chunkCount(0)).toBe(1);
    expect(chunkCount(1)).toBe(1);
    expect(chunkCount(1024 * 1024)).toBe(1);
    expect(chunkCount(1024 * 1024 + 1)).toBe(2);
  });

  it("maps byte offsets to chunk indexes", () => {
    expect(chunkIndexOf(0)).toBe(0);
    expect(chunkIndexOf(1024 * 1024 - 1)).toBe(0);
    expect(chunkIndexOf(1024 * 1024)).toBe(1);
  });
});

describe("blind index", () => {
  it("is stable, case-insensitive and value-specific", async () => {
    const key = await importBlindIndexKey(bytesToBase64(randomBytes(32)));
    const a = await blindIndex(key, "User@Example.com ");
    const b = await blindIndex(key, "user@example.com");
    const c = await blindIndex(key, "other@example.com");

    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

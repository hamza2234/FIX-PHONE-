import { base64ToBytes, bytesToBase64, randomBytes } from "./crypto";
import { timingSafeEqualBytes } from "./timing-safe";

const ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BITS = 256;
const MIN_LENGTH = 10;

const encoder = new TextEncoder();

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_LENGTH) return "password_too_short";
  if (password.length > 256) return "password_too_long";
  if (!/[A-Za-z\u0600-\u06FF]/.test(password) || !/[0-9]/.test(password)) {
    return "password_too_weak";
  }
  return null;
}

export async function hashPassword(password: string, iterations = ITERATIONS): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, iterations);
  return `pbkdf2$sha256$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 5) return false;
  const [scheme, hashName, iterationsRaw, saltRaw, hashRaw] = parts;
  if (scheme !== "pbkdf2" || hashName !== "sha256") return false;
  if (!iterationsRaw || !saltRaw || !hashRaw) return false;

  const iterations = Number(iterationsRaw);
  if (!Number.isInteger(iterations) || iterations < 1) return false;

  const expected = base64ToBytes(hashRaw);
  const actual = await derive(password, base64ToBytes(saltRaw), iterations);
  return timingSafeEqualBytes(actual, expected);
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password) as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    baseKey,
    KEY_BITS,
  );
  return new Uint8Array(bits);
}

import { base64ToBytes, bytesToBase64 } from "./crypto";
import { timingSafeEqualBytes } from "./timing-safe";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface JwtClaims {
  sub: string;
  sid: string;
  role: string;
  iat: number;
  exp: number;
}

export async function importJwtKey(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key);
  if (raw.byteLength < 32) throw new Error("JWT key must be at least 32 bytes");
  return crypto.subtle.importKey(
    "raw",
    raw as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signJwt(
  claims: { sub: string; sid: string; role: string; ttlSeconds: number },
  key: CryptoKey,
  now = Date.now(),
): Promise<string> {
  const iat = Math.floor(now / 1000);
  const payload: JwtClaims = {
    sub: claims.sub,
    sid: claims.sid,
    role: claims.role,
    iat,
    exp: iat + claims.ttlSeconds,
  };
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${header}.${body}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(signingInput)),
  );
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export async function verifyJwt(
  token: string,
  key: CryptoKey,
  now = Date.now(),
): Promise<JwtClaims | null> {
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  const [header, body, signature] = segments;
  if (!header || !body || !signature) return null;

  const expected = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`${header}.${body}`)),
  );
  if (!timingSafeEqualBytes(expected, base64UrlDecode(signature))) return null;

  let claims: unknown;
  try {
    claims = JSON.parse(decoder.decode(base64UrlDecode(body)));
  } catch {
    return null;
  }
  if (!isClaims(claims)) return null;
  if (claims.exp * 1000 <= now) return null;
  return claims;
}

function isClaims(value: unknown): value is JwtClaims {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.sub === "string" &&
    typeof c.sid === "string" &&
    typeof c.role === "string" &&
    typeof c.iat === "number" &&
    typeof c.exp === "number"
  );
}

function base64UrlEncode(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return base64ToBytes(normalized + padding);
}

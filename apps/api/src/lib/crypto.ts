import { gcm } from "@noble/ciphers/aes.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";

const CHUNK_SIZE = 1024 * 1024;
const IV_BYTES = 12;
const NONCE_PREFIX_BYTES = 8;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export { CHUNK_SIZE };

export interface WrappedDek {
  kekVersion: number;
  iv: string;
  data: string;
}

const encoder = new TextEncoder();

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function importKek(base64Key: string): Uint8Array {
  const raw = base64ToBytes(base64Key);
  if (raw.byteLength !== KEY_BYTES) {
    throw new Error("KEK must be 32 raw bytes (AES-256)");
  }
  return raw;
}

export function generateDek(): Uint8Array {
  return randomBytes(KEY_BYTES);
}

export function wrapDek(dek: Uint8Array, kek: Uint8Array, kekVersion: number): WrappedDek {
  if (dek.byteLength !== KEY_BYTES) throw new Error("DEK must be 32 bytes");
  const iv = randomBytes(IV_BYTES);
  const wrapped = gcm(kek, iv).encrypt(dek);
  return { kekVersion, iv: bytesToBase64(iv), data: bytesToBase64(wrapped) };
}

export function unwrapDek(wrapped: WrappedDek, kek: Uint8Array): Uint8Array {
  const dek = gcm(kek, base64ToBytes(wrapped.iv)).decrypt(base64ToBytes(wrapped.data));
  if (dek.byteLength !== KEY_BYTES) throw new Error("unwrapped DEK has the wrong length");
  return dek;
}

export function chunkNonce(fileNonce: Uint8Array, index: number): Uint8Array {
  if (fileNonce.byteLength !== NONCE_PREFIX_BYTES) {
    throw new Error(`fileNonce must be ${NONCE_PREFIX_BYTES} bytes`);
  }
  if (!Number.isInteger(index) || index < 0 || index > 0xffffffff) {
    throw new Error("chunk index out of range");
  }
  const iv = new Uint8Array(IV_BYTES);
  iv.set(fileNonce, 0);
  new DataView(iv.buffer).setUint32(NONCE_PREFIX_BYTES, index, false);
  return iv;
}

export function chunkCount(size: number): number {
  if (size < 0 || !Number.isFinite(size)) throw new Error("invalid size");
  return Math.max(1, Math.ceil(size / CHUNK_SIZE));
}

export function chunkIndexOf(offset: number): number {
  if (!Number.isInteger(offset) || offset < 0) throw new Error("invalid offset");
  return Math.floor(offset / CHUNK_SIZE);
}

export function encryptChunk(
  dek: Uint8Array,
  fileNonce: Uint8Array,
  index: number,
  plaintext: Uint8Array,
): Uint8Array {
  return gcm(dek, chunkNonce(fileNonce, index)).encrypt(plaintext);
}

export function decryptChunk(
  dek: Uint8Array,
  fileNonce: Uint8Array,
  index: number,
  ciphertext: Uint8Array,
): Uint8Array {
  return gcm(dek, chunkNonce(fileNonce, index)).decrypt(ciphertext);
}

export function chunkPlaintextLength(chunkSizeSoFar: number): number {
  return chunkSizeSoFar;
}

export function ciphertextLength(plaintextLength: number): number {
  return plaintextLength + TAG_BYTES;
}

export function importBlindIndexKey(base64Key: string): Uint8Array {
  const raw = base64ToBytes(base64Key);
  if (raw.byteLength < KEY_BYTES) {
    throw new Error("blind index key must be at least 32 bytes");
  }
  return raw;
}

export function blindIndex(key: Uint8Array, value: string): string {
  const mac = hmac(sha256, key, encoder.encode(value.trim().toLowerCase()));
  return bytesToBase64(mac);
}

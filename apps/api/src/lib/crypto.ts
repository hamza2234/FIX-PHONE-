const CHUNK_SIZE = 1024 * 1024;
const IV_BYTES = 12;
const NONCE_PREFIX_BYTES = 8;
const TAG_BITS = 128;
const TAG_BYTES = TAG_BITS / 8;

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

export async function importKek(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key);
  if (raw.byteLength !== 32) {
    throw new Error("KEK must be 32 raw bytes (AES-256)");
  }
  return crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function generateDek(): Promise<CryptoKey> {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  return key as CryptoKey;
}

export async function wrapDek(
  dek: CryptoKey,
  kek: CryptoKey,
  kekVersion: number,
): Promise<WrappedDek> {
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", dek)) as ArrayBuffer);
  const iv = randomBytes(IV_BYTES);
  const wrapped = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, tagLength: TAG_BITS }, kek, raw as BufferSource),
  );
  return { kekVersion, iv: bytesToBase64(iv), data: bytesToBase64(wrapped) };
}

export async function unwrapDek(wrapped: WrappedDek, kek: CryptoKey): Promise<CryptoKey> {
  const iv = base64ToBytes(wrapped.iv);
  const raw = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource, tagLength: TAG_BITS },
    kek,
    base64ToBytes(wrapped.data) as BufferSource,
  );
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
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

export async function encryptChunk(
  dek: CryptoKey,
  fileNonce: Uint8Array,
  index: number,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  const iv = chunkNonce(fileNonce, index);
  const out = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource, tagLength: TAG_BITS },
    dek,
    plaintext as BufferSource,
  );
  return new Uint8Array(out);
}

export async function decryptChunk(
  dek: CryptoKey,
  fileNonce: Uint8Array,
  index: number,
  ciphertext: Uint8Array,
): Promise<Uint8Array> {
  const iv = chunkNonce(fileNonce, index);
  const out = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource, tagLength: TAG_BITS },
    dek,
    ciphertext as BufferSource,
  );
  return new Uint8Array(out);
}

export function chunkPlaintextLength(chunkSizeSoFar: number): number {
  return chunkSizeSoFar;
}

export function ciphertextLength(plaintextLength: number): number {
  return plaintextLength + TAG_BYTES;
}

export async function importBlindIndexKey(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key);
  if (raw.byteLength < 32) {
    throw new Error("blind index key must be at least 32 bytes");
  }
  return crypto.subtle.importKey(
    "raw",
    raw as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

export async function blindIndex(key: CryptoKey, value: string): Promise<string> {
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(value.trim().toLowerCase()),
  );
  return bytesToBase64(new Uint8Array(mac));
}

import "server-only";

const encoder = new TextEncoder();

const toHex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** HMAC-SHA-256 of a UTF-8 message with a UTF-8 key, as lowercase hex (pgcrypto-compatible). */
export async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message)));
}

/** SHA-256 of a UTF-8 string, as lowercase hex (same as pgcrypto's digest()). */
export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

/** SHA-256 of raw bytes, as lowercase hex (server-side check of an upload). */
export async function sha256BytesHex(bytes: Uint8Array): Promise<string> {
  // A copy backed by a plain ArrayBuffer (WebCrypto rejects shared buffers).
  return toHex(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
}

/** Compares two secrets in time independent of where they differ (hashes equalise length). */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const x = new Uint8Array(hashA);
  const y = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Base64url without padding (RFC 4648 § 5). */
export function base64url(bytes: Uint8Array): string {
  return base64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Base64 (RFC 4648 § 4); converts in 32 KiB slices, so a 20 MB PDF stays cheap. */
export function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}

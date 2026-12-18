import "server-only";
import { AwsClient } from "aws4fetch";
import { PDF_CONTENT_TYPE } from "@/lib/pdf-file";
import type { R2Signing } from "@/server/platform/env";

/** Presigned PUTs live for ten minutes (ADR 0007). */
export const UPLOAD_URL_TTL_SECONDS = 600;

/**
 * The S3 endpoint of the account (EU jurisdiction: D2). Presigning works
 * only there; the CSP allows exactly this origin (uploadOriginOf).
 */
export function r2Origin(signing: Pick<R2Signing, "accountId" | "jurisdiction">): string {
  const eu = signing.jurisdiction === "eu" ? ".eu" : "";
  return `https://${signing.accountId}${eu}.r2.cloudflarestorage.com`;
}

/**
 * A presigned PUT for exactly one key and one content type (threat model
 * TB3 S/T): the browser must send `Content-Type: application/pdf`, which is
 * part of the signature. The size is checked after the upload (confirm).
 */
export async function presignPut(signing: R2Signing, key: string): Promise<string> {
  const client = new AwsClient({
    accessKeyId: signing.accessKeyId,
    secretAccessKey: signing.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const url = new URL(`${r2Origin(signing)}/${signing.bucket}/${key}`);
  url.searchParams.set("X-Amz-Expires", String(UPLOAD_URL_TTL_SECONDS));
  const signed = await client.sign(new Request(url, { method: "PUT" }), {
    headers: { "content-type": PDF_CONTENT_TYPE },
    aws: { signQuery: true, allHeaders: true },
  });
  return signed.url;
}

export interface StoredObject {
  size: number;
  head: Uint8Array;
}

/** Size and the first bytes of an uploaded object, or null when it is missing. */
export async function inspectObject(
  bucket: R2Bucket,
  key: string,
  headBytes = 1024,
): Promise<StoredObject | null> {
  const object = await bucket.get(key, { range: { offset: 0, length: headBytes } });
  if (!object) return null;
  return { size: object.size, head: new Uint8Array(await object.arrayBuffer()) };
}

export async function readObject(bucket: R2Bucket, key: string): Promise<Uint8Array | null> {
  const object = await bucket.get(key);
  return object ? new Uint8Array(await object.arrayBuffer()) : null;
}

/** R2 deletes at most 1,000 keys per call; a listing page holds as many. */
const DELETE_BATCH = 1000;

/**
 * Deletes every object under `prefix` (a building's uploads, keys.ts) and
 * returns how many there were. Refuses anything but a building prefix, so a
 * bug can never empty the bucket.
 */
export async function deletePrefix(bucket: R2Bucket, prefix: string): Promise<number> {
  if (!/^b\/[0-9a-f-]{36}\/$/.test(prefix)) throw new Error("not a building prefix");
  let deleted = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: DELETE_BATCH });
    const keys = page.objects.map((object) => object.key);
    if (keys.length > 0) await bucket.delete(keys);
    deleted += keys.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}

export type ByteRange = { offset: number; length: number };

/**
 * Parses a single `Range: bytes=a-b` (or `a-`, `-n`) against a size. Null
 * for no header; "invalid" for one we cannot satisfy (416).
 */
export function parseRange(header: string | null, size: number): ByteRange | null | "invalid" {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return "invalid";
  const [, from = "", to = ""] = match;
  if (from === "") {
    const suffix = Math.min(Number(to), size);
    return suffix > 0 ? { offset: size - suffix, length: suffix } : "invalid";
  }
  const start = Number(from);
  const end = to === "" ? size - 1 : Math.min(Number(to), size - 1);
  if (start >= size || end < start) return "invalid";
  return { offset: start, length: end - start + 1 };
}

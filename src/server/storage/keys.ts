import "server-only";
import { z } from "zod";

/**
 * R2 object keys (ADR 0007): ids only — no file names, titles or personal
 * data — so a key in a log or a bucket listing reveals nothing.
 */
export function documentKey(buildingId: string, documentId: string, version: number): string {
  z.uuid().parse(buildingId);
  z.uuid().parse(documentId);
  z.number().int().min(1).parse(version);
  return `b/${buildingId}/d/${documentId}/v${version}.pdf`;
}

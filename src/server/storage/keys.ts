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

/**
 * Everything a building's own uploads put in R2 (`b/<id>/`). A demo copy's
 * documents point at the template's objects instead, so deleting a copy's
 * prefix removes only what was uploaded inside that copy (ADR 0011).
 */
export function buildingPrefix(buildingId: string): string {
  z.uuid().parse(buildingId);
  return `b/${buildingId}/`;
}

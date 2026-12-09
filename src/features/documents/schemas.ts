import { z } from "zod";
import { DOC_TYPES, VISIBILITIES } from "@/lib/documents";
import { PDF_CONTENT_TYPE, PDF_MAX_BYTES } from "@/lib/pdf-file";

export const Visibility = z.enum(VISIBILITIES);

const unitMatchesVisibility = (v: { visibility: string; unitId?: string }) =>
  (v.visibility === "unit") === Boolean(v.unitId);

/** createUpload (architecture § 9.1): what the browser declares before the PUT. */
export const CreateUploadInput = z
  .object({
    buildingId: z.uuid(),
    fileName: z.string().trim().min(1).max(255),
    contentType: z.literal(PDF_CONTENT_TYPE),
    sizeBytes: z.number().int().positive().max(PDF_MAX_BYTES),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    visibility: Visibility,
    unitId: z.uuid().optional(),
  })
  .refine(unitMatchesVisibility, { path: ["unitId"] });
export type CreateUploadInput = z.infer<typeof CreateUploadInput>;

export const DocumentRef = z.object({ buildingId: z.uuid(), documentId: z.uuid() });

export const SetVisibilityInput = DocumentRef.extend({
  visibility: Visibility,
  unitId: z.uuid().optional(),
}).refine(unitMatchesVisibility, { path: ["unitId"] });

export const SetPublishedInput = DocumentRef.extend({
  published: z.enum(["true", "false"]).transform((value) => value === "true"),
});

/** Drive search params; anything malformed is ignored, never an error page. */
export const DriveSearch = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  type: z.enum(DOC_TYPES).optional().catch(undefined),
  year: z.coerce.number().int().min(1900).max(2100).optional().catch(undefined),
  vis: Visibility.optional().catch(undefined),
  review: z.literal("1").optional().catch(undefined),
});
export type DriveSearch = z.infer<typeof DriveSearch>;

export const LoadMoreInput = z.object({
  buildingId: z.uuid(),
  cursor: z.string().min(1).max(200),
  search: DriveSearch,
});

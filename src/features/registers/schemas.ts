import { z } from "zod";
import { EQUIPMENT, RULE_TOPICS } from "@/lib/extraction";

/** Resolutions log search params; anything malformed is ignored (never an error page). */
export const ResolutionSearch = z.object({
  /** Words in the number, title or text (QA GAP-1; diacritics and case ignored). */
  q: z.string().trim().max(100).optional().catch(undefined),
  topic: z.enum(RULE_TOPICS).optional().catch(undefined),
  year: z.coerce.number().int().min(1900).max(2100).optional().catch(undefined),
  superseded: z.literal("1").optional().catch(undefined),
});
export type ResolutionSearch = z.infer<typeof ResolutionSearch>;

/** Contracts table (US-08 "sortable and filterable"; QA GAP-2). */
export const CONTRACT_SORTS = ["notice", "end", "supplier", "price"] as const;
export const CONTRACT_FILTERS = ["notice_soon", "auto_renewal", "pending"] as const;
export const ContractSearch = z.object({
  sort: z.enum(CONTRACT_SORTS).optional().catch(undefined),
  show: z.enum(CONTRACT_FILTERS).optional().catch(undefined),
});
export type ContractSearch = z.infer<typeof ContractSearch>;

/** Inspections calendar (US-08; QA GAP-2). */
export const INSPECTION_SORTS = ["equipment", "due"] as const;
export const INSPECTION_FILTERS = ["overdue", "defects"] as const;
export const InspectionSearch = z.object({
  equipment: z.enum(EQUIPMENT).optional().catch(undefined),
  show: z.enum(INSPECTION_FILTERS).optional().catch(undefined),
  sort: z.enum(INSPECTION_SORTS).optional().catch(undefined),
});
export type InspectionSearch = z.infer<typeof InspectionSearch>;

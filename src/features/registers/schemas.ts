import { z } from "zod";
import { RULE_TOPICS } from "@/lib/extraction";

/** Resolutions log search params; anything malformed is ignored (never an error page). */
export const ResolutionSearch = z.object({
  topic: z.enum(RULE_TOPICS).optional().catch(undefined),
  year: z.coerce.number().int().min(1900).max(2100).optional().catch(undefined),
  superseded: z.literal("1").optional().catch(undefined),
});
export type ResolutionSearch = z.infer<typeof ResolutionSearch>;

import { z } from "zod";

export const SetObligationStatusInput = z.object({
  buildingId: z.uuid(),
  obligationIds: z.array(z.uuid()).min(1).max(200),
  status: z.enum(["open", "done", "dismissed"]),
});

/** "Přidat termín ručně" (04-screens § 10). */
export const CreateObligationInput = z.object({
  buildingId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  dueOn: z.iso.date(),
  visibility: z.enum(["board", "owners"]),
});

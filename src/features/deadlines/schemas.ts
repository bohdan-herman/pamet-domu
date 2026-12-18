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

/** "Přiřadit" (C§25): a board member, or null for nobody. */
export const AssignObligationInput = z.object({
  buildingId: z.uuid(),
  obligationId: z.uuid(),
  assigneeId: z.uuid().nullable(),
});

/** "Odložit…" (C§25): the new due date. */
export const PostponeObligationInput = z.object({
  buildingId: z.uuid(),
  obligationId: z.uuid(),
  dueOn: z.iso.date(),
});

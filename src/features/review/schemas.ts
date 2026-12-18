import { z } from "zod";

const Ref = z.object({ buildingId: z.uuid() });

/** One field's decision; an edit carries the typed text, parsed per kind on the server. */
export const ReviewFieldInput = z.discriminatedUnion("action", [
  Ref.extend({ fieldId: z.uuid(), action: z.enum(["confirm", "reject", "reset"]) }),
  Ref.extend({
    fieldId: z.uuid(),
    action: z.literal("edit"),
    text: z.string().max(4000),
    unit: z.string().max(10).optional(),
  }),
]);
export type ReviewFieldInput = z.infer<typeof ReviewFieldInput>;

export const DocumentInput = Ref.extend({ documentId: z.uuid() });

export const ResetFieldsInput = DocumentInput.extend({
  fieldIds: z.array(z.uuid()).min(1).max(500),
});

export const SupersessionInput = Ref.extend({
  resolutionId: z.uuid(),
  supersedesId: z.uuid().nullable(),
});

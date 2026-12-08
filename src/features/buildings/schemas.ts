import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined);

export const CreateBuildingInput = z.object({
  name: z.string().trim().min(1).max(120),
  street: optionalText(120),
  city: optionalText(80),
  postalCode: z
    .string()
    .transform((v) => v.replace(/\s/g, ""))
    .pipe(z.union([z.literal(""), z.string().regex(/^\d{5}$/)]))
    .transform((v) => v || undefined),
});

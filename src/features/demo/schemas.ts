import { z } from "zod";
import { DemoPersonaKeySchema } from "@/lib/demo";

/** POST /api/demo/start (architecture § 9.2). */
export const DemoStartBody = z.object({
  turnstileToken: z.string().max(2048).optional(),
  locale: z.enum(["cs", "en"]),
});

/** The persona switch (C§26): who to become, in which copy, and where from. */
export const SwitchPersonaInput = z.object({
  locale: z.enum(["cs", "en"]),
  buildingId: z.uuid(),
  persona: DemoPersonaKeySchema,
  /** The page the switch was made on (same building only, see personaTarget). */
  from: z
    .string()
    .max(300)
    .regex(/^\/(cs|en)(\/[A-Za-z0-9-]+)*$/),
});

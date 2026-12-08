import { z } from "zod";
import { normalizeInviteCode } from "@/lib/invite-code";

export const BuildingId = z.uuid();
export const Role = z.enum(["board", "owner"]);

export const InviteCode = z
  .string()
  .max(40)
  .transform((value, ctx) => {
    const code = normalizeInviteCode(value);
    if (!code) {
      ctx.addIssue({ code: "custom", message: "invite code" });
      return z.NEVER;
    }
    return code;
  });

/** An owner invite names its unit (04-screens § 14, design review M1, m-3). */
export const CreateInviteInput = z
  .object({
    buildingId: BuildingId,
    role: Role,
    unitId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    expiresInDays: z.coerce.number().int().min(1).max(30),
    maxUses: z.coerce.number().int().min(1).max(5),
  })
  .refine((invite) => invite.role === "board" || invite.unitId !== null, {
    path: ["unitId"],
    message: "an owner invite needs a unit",
  });

export const RevokeInviteInput = z.object({ buildingId: BuildingId, inviteId: z.uuid() });
export const SetRoleInput = z.object({
  buildingId: BuildingId,
  membershipId: z.uuid(),
  role: Role,
});
export const RevokeMemberInput = z.object({ buildingId: BuildingId, membershipId: z.uuid() });

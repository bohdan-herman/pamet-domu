"use server";

import { getFormatter, getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { keepValues, type FormState } from "@/lib/form-state";
import { qrPath, type QrPath } from "@/lib/qr";
import { getEnv } from "@/server/platform/env";
import { clientIp, withinLimit } from "@/server/platform/ratelimit";
import { requireBoard, requireUser } from "@/server/auth/guards";
import { getBuildingSummary } from "@/server/dal/buildings";
import { createInvite, redeemInvite, revokeInvite } from "@/server/dal/invites";
import { revokeMember, setMemberRole } from "@/server/dal/members";
import { failure, fieldErrors, guarded, localeOf } from "@/features/shared/action";
import { dropInviteCode, heldInviteCode, holdInviteCode } from "./invite-cookie";
import {
  CreateInviteInput,
  InviteCode,
  RevokeInviteInput,
  RevokeMemberInput,
  SetRoleInput,
} from "./schemas";

const settingsPath = (locale: string, buildingId: string) => `/${locale}/b/${buildingId}/settings`;

// ─── Invites (board) ────────────────────────────────────────────────────────

export interface CreatedInvite {
  status: "success";
  message: string;
  code: string;
  link: string;
  qr: QrPath;
  print: { building: string; unit: string | null; validUntil: string };
}

export async function createInviteAction(
  _: FormState<CreatedInvite>,
  formData: FormData,
): Promise<FormState<CreatedInvite>> {
  const locale = localeOf(formData);
  const input = CreateInviteInput.safeParse(Object.fromEntries(formData));
  if (!input.success) {
    const t = await getTranslations({ locale, namespace: "Errors" });
    return failure(locale, "invalid", {
      fields: fieldErrors(input.error, {
        unitId: t("unitRequired"),
        expiresInDays: t("expiresInDays"),
        maxUses: t("maxUses"),
      }),
      values: keepValues(formData, ["unitId", "role", "expiresInDays", "maxUses"]),
    });
  }

  return guarded(locale, async () => {
    const { buildingId, ...invite } = input.data;
    const board = await requireBoard(buildingId);
    const created = await createInvite(board, invite);
    if (!created.ok) return failure(locale, "not_found");

    const building = await getBuildingSummary(board);
    const requestHeaders = await headers();
    const protocol = new URL(getEnv().BETTER_AUTH_URL).protocol;
    // The code rides in the fragment, which browsers never send to a server.
    const link = `${protocol}//${requestHeaders.get("host")}/${locale}/invite#${created.code}`;
    const t = await getTranslations({ locale, namespace: "Invites" });
    const format = await getFormatter({ locale });
    revalidatePath(`${settingsPath(locale, buildingId)}/invites`);
    return {
      status: "success" as const,
      message: t("resultTitle"),
      code: created.code,
      link,
      qr: qrPath(link),
      print: {
        building: building?.name ?? "",
        unit: created.unitLabel,
        validUntil: format.dateTime(created.expiresAt, {
          dateStyle: "medium",
          timeZone: "Europe/Prague",
        }),
      },
    };
  });
}

export async function revokeInviteAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = RevokeInviteInput.safeParse(Object.fromEntries(formData));
  if (!input.success) return failure(locale, "invalid");
  return guarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    if (!(await revokeInvite(board, input.data.inviteId))) return failure(locale, "not_found");
    revalidatePath(`${settingsPath(locale, board.buildingId)}/invites`);
    const t = await getTranslations({ locale, namespace: "Invites" });
    return { status: "success" as const, message: t("revoked") };
  });
}

// ─── Members (board) ────────────────────────────────────────────────────────

export async function setRoleAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = SetRoleInput.safeParse(Object.fromEntries(formData));
  if (!input.success) return failure(locale, "invalid");
  return guarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await setMemberRole(board, input.data.membershipId, input.data.role);
    const t = await getTranslations({ locale, namespace: "Members" });
    if (!result.ok) {
      return result.code === "last_board_member"
        ? failure(locale, "conflict", { message: t("lastBoard") })
        : failure(locale, "not_found");
    }
    revalidatePath(settingsPath(locale, board.buildingId), "layout");
    // The row's toast names the person (MemberActions); nothing to add here.
    return { status: "success" as const, message: "" };
  });
}

export async function revokeMemberAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = RevokeMemberInput.safeParse(Object.fromEntries(formData));
  if (!input.success) return failure(locale, "invalid");
  const result = await guarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await revokeMember(board, input.data.membershipId);
    const t = await getTranslations({ locale, namespace: "Members" });
    if (!result.ok) {
      return result.code === "last_board_member"
        ? failure(locale, "conflict", { message: t("lastBoard") })
        : failure(locale, "not_found");
    }
    // Leaving the building: the settings page is no longer theirs to see.
    if (input.data.membershipId === board.membershipId) return null;
    revalidatePath(`/${locale}/b/${board.buildingId}`, "layout");
    return { status: "success" as const, message: "" };
  });
  if (result === null) redirect(`/${locale}/b`);
  return result;
}

// ─── Redeeming (anyone holding a code) ──────────────────────────────────────

/** Typed or scanned code → held in a cookie → the invite page shows it. */
export async function enterInviteCodeAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const values = keepValues(formData, ["code"]);
  const code = InviteCode.safeParse(formData.get("code") ?? "");
  if (!code.success) {
    const t = await getTranslations({ locale, namespace: "Invite" });
    return failure(locale, "invalid", {
      message: t("wrong"),
      fields: { code: t("wrong") },
      values,
    });
  }
  const result = await guarded(locale, async () => {
    if (!(await withinLimit(getEnv().RL_AUTH, `auth:${clientIp(await headers())}`))) {
      return failure(locale, "rate_limited", { values });
    }
    await holdInviteCode(code.data);
    return null;
  });
  if (result) return result;
  redirect(`/${locale}/invite`);
}

export async function forgetInviteCodeAction(formData: FormData): Promise<void> {
  const locale = localeOf(formData);
  await dropInviteCode();
  redirect(`/${locale}/invite`);
}

export async function redeemInviteAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const result = await guarded(locale, async () => {
    const user = await requireUser();
    if (!(await withinLimit(getEnv().RL_AUTH, `auth:${clientIp(await headers())}`))) {
      return failure(locale, "rate_limited");
    }
    const code = await heldInviteCode();
    const redeemed = code ? await redeemInvite(user, code) : { ok: false as const };
    if (!redeemed.ok) {
      const t = await getTranslations({ locale, namespace: "Invite" });
      return failure(locale, "invalid", { message: t("wrong") });
    }
    await dropInviteCode();
    return redeemed.buildingId;
  });
  if (typeof result !== "string") return result;
  redirect(`/${locale}/b/${result}?joined=1`);
}

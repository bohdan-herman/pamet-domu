import "server-only";
import type { BoardViewer, MemberRole } from "@/server/auth/guards";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import { withJob, withUser, type Viewer } from "@/server/db/rls";
import { generateInviteCode } from "@/lib/invite-code";
import { sha256Hex } from "@/server/platform/crypto";
import { audit } from "./audit";

export type InviteState = "valid" | "expired" | "used" | "revoked";

export interface NewInvite {
  unitId: string | null;
  role: MemberRole;
  expiresInDays: number; // 1–30, checked by the schema and by the database
  maxUses: number; // 1–5
}

export type CreateInviteResult =
  | { ok: true; inviteId: string; code: string; expiresAt: Date; unitLabel: string | null }
  | { ok: false; code: "not_found" };

/**
 * Creates an invite and returns its code once; only the hash is stored. The
 * expiry is computed by the database clock, so the 30-day cap holds exactly.
 */
export async function createInvite(
  viewer: BoardViewer,
  input: NewInvite,
): Promise<CreateInviteResult> {
  const code = generateInviteCode();
  const codeHash = await sha256Hex(code);
  return withUser(viewer, async (tx) => {
    let unitLabel: string | null = null;
    if (input.unitId) {
      const unit = await tx.unit.findFirst({
        where: { id: input.unitId, buildingId: viewer.buildingId },
        select: { label: true },
      });
      if (!unit) return { ok: false, code: "not_found" };
      unitLabel = unit.label;
    }
    const rows = await tx.$queryRaw<{ id: string; expires_at: Date }[]>`
      insert into invites (building_id, unit_id, role, code_hash, expires_at, max_uses, created_by_id)
      values (${viewer.buildingId}::uuid, ${input.unitId}::uuid, ${input.role}::member_role, ${codeHash},
              now() + make_interval(days => ${input.expiresInDays}::int), ${input.maxUses}::smallint,
              ${viewer.userId}::uuid)
      returning id::text, expires_at`;
    const row = rows[0];
    if (!row) throw new Error("invite insert returned no row");
    await audit(tx, {
      buildingId: viewer.buildingId,
      action: "invite.create",
      target: { type: "invite", id: row.id },
      metadata: { role: input.role, maxUses: input.maxUses, days: input.expiresInDays },
    });
    return { ok: true, inviteId: row.id, code, expiresAt: row.expires_at, unitLabel };
  });
}

export interface InviteRow {
  id: string;
  role: MemberRole;
  unitLabel: string | null;
  expiresAt: Date;
  usedCount: number;
  maxUses: number;
  state: InviteState;
}

const stateOf = (
  i: { revokedAt: Date | null; expiresAt: Date; usedCount: number; maxUses: number },
  now: Date,
) =>
  i.revokedAt
    ? "revoked"
    : i.expiresAt <= now
      ? "expired"
      : i.usedCount >= i.maxUses
        ? "used"
        : "valid";

/** The 50 newest invites of the building, usable ones first. */
export async function listInvites(viewer: BoardViewer): Promise<InviteRow[]> {
  const rows = await withUser(viewer, (tx) =>
    tx.invite.findMany({
      where: { buildingId: viewer.buildingId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        role: true,
        expiresAt: true,
        usedCount: true,
        maxUses: true,
        revokedAt: true,
        unit: { select: { label: true } },
      },
    }),
  );
  const now = new Date();
  const invites = rows.map((r) => ({
    id: r.id,
    role: r.role,
    unitLabel: r.unit?.label ?? null,
    expiresAt: r.expiresAt,
    usedCount: r.usedCount,
    maxUses: r.maxUses,
    state: stateOf(r, now) as InviteState,
  }));
  return [
    ...invites.filter((i) => i.state === "valid"),
    ...invites.filter((i) => i.state !== "valid"),
  ];
}

/** For the home checklist: invites created and how many have been used at least once. */
export async function countInvites(viewer: BoardViewer): Promise<{ total: number; used: number }> {
  return withUser(viewer, async (tx) => {
    const where = { buildingId: viewer.buildingId };
    const total = await tx.invite.count({ where });
    const used =
      total === 0 ? 0 : await tx.invite.count({ where: { ...where, usedCount: { gt: 0 } } });
    return { total, used };
  });
}

export async function revokeInvite(viewer: BoardViewer, inviteId: string): Promise<boolean> {
  return withUser(viewer, async (tx) => {
    const { count } = await tx.invite.updateMany({
      where: { id: inviteId, buildingId: viewer.buildingId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) return false;
    await audit(tx, {
      buildingId: viewer.buildingId,
      action: "invite.revoke",
      target: { type: "invite", id: inviteId },
    });
    return true;
  });
}

export interface InvitePreview {
  buildingName: string;
  unitLabel: string | null;
  role: MemberRole;
  expiresAt: Date;
  state: InviteState;
}

/**
 * What the holder of a code may see before joining (04-screens § 2). Runs
 * without a user (the visitor may not have an account yet) under a signed
 * job context; app.invite_preview() reveals one invite, by its code only.
 */
export async function previewInvite(code: string): Promise<InvitePreview | null> {
  const rows = await withJob(
    "invite-preview",
    (tx) =>
      tx.$queryRaw<
        {
          building_name: string;
          unit_label: string | null;
          role: MemberRole;
          expires_at: Date;
          state: InviteState;
        }[]
      >`select building_name, unit_label, role, expires_at, state from app.invite_preview(${code})`,
  );
  const row = rows[0];
  if (!row) return null;
  return {
    buildingName: row.building_name,
    unitLabel: row.unit_label,
    role: row.role,
    expiresAt: row.expires_at,
    state: row.state,
  };
}

export type RedeemResult = { ok: true; buildingId: string } | { ok: false };

/** Joins the invite's building; every failure looks the same (US-02). */
export async function redeemInvite(viewer: Viewer, code: string): Promise<RedeemResult> {
  try {
    const rows = await withUser(
      viewer,
      (tx) => tx.$queryRaw<{ id: string }[]>`select app.redeem_invite(${code})::text as id`,
    );
    const buildingId = rows[0]?.id;
    return buildingId ? { ok: true, buildingId } : { ok: false };
  } catch (error) {
    if (dbErrorInfo(error).sqlState === SQLSTATE.raised) return { ok: false };
    throw error;
  }
}

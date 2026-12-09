import "server-only";
import type { Tx } from "@/server/db/context";

export type AuditAction =
  | "units.add"
  | "invite.create"
  | "invite.revoke"
  | "member.role_change"
  | "member.revoke"
  | "document.upload"
  | "document.visibility"
  | "document.publish"
  | "document.unpublish"
  | "document.retry";

/**
 * Appends to audit_log inside the caller's transaction (threat model TB1 R).
 * The actor and request id come from the signed context; metadata carries
 * ids and enums only, never names, e-mails or text.
 */
export async function audit(
  tx: Tx,
  entry: {
    buildingId: string;
    action: AuditAction;
    target: { type: string; id: string };
    metadata?: Record<string, string | number | boolean | null>;
  },
): Promise<void> {
  const metadata = JSON.stringify(entry.metadata ?? {});
  await tx.$executeRaw`select app.audit(${entry.buildingId}::uuid, ${entry.action}, ${entry.target.type},
    ${entry.target.id}::uuid, ${metadata}::jsonb)`;
}

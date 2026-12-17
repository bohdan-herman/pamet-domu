import "server-only";
import { z } from "zod";
import type { DemoPersonaUsers } from "@/lib/demo";
import { dbErrorInfo } from "@/server/db/errors";
import { withJob } from "@/server/db/rls";
import type { TemplateMember } from "@/server/demo/personas";
import { IngestStepName } from "@/server/queue/messages";
import type { StaleStep } from "./ingest";

/**
 * Demo template and private copies (M7, ADR 0011): job context only,
 * through the narrow job functions of migration 20261215200000_demo_copies.
 * A member reads their own copy's row with the membership
 * (findMemberContext).
 */

export interface DemoTemplate {
  templateId: string;
  members: TemplateMember[];
}

const TemplateRow = z.object({
  template_id: z.uuid(),
  user_id: z.uuid(),
  role: z.enum(["board", "owner"]),
  unit_labels: z.array(z.string()),
});

/** The template and its active members, or null when no template is seeded. */
export async function loadDemoTemplate(): Promise<DemoTemplate | null> {
  const rows = await withJob(
    "demo.template",
    (tx) =>
      tx.$queryRaw<unknown[]>`select template_id, user_id, role::text, unit_labels
                                from app.demo_template()`,
  );
  const parsed = z.array(TemplateRow).parse(rows);
  const first = parsed[0];
  if (!first) return null;
  return {
    templateId: first.template_id,
    members: parsed.map((row) => ({
      userId: row.user_id,
      role: row.role,
      unitLabels: row.unit_labels,
    })),
  };
}

export interface CloneInput {
  templateId: string;
  /** Template member → the new persona user standing in for them. */
  map: { from: string; to: string }[];
  personas: DemoPersonaUsers;
  ttlHours: number;
  maxActiveCopies: number;
  /** The template's story date (ISO): deadlines move by the days since then. */
  storyDate: string;
}

export type CloneResult =
  | {
      ok: true;
      buildingId: string;
      /** Older copies marked expired to keep the cap (purged right after). */
      recycled: number;
    }
  /** Every copy is younger than the recycling age (security review M2). */
  | { ok: false; code: "demo_full" };

const CloneRow = z.object({ building_id: z.uuid(), recycled: z.number().int() });

/** Clones the template into a private copy (app.clone_demo_building). */
export async function cloneDemoBuilding(input: CloneInput): Promise<CloneResult> {
  const from = input.map.map((pair) => pair.from);
  const to = input.map.map((pair) => pair.to);
  let rows: unknown[];
  try {
    rows = await withJob(
      "demo.clone",
      (tx) =>
        tx.$queryRaw<unknown[]>`select building_id, recycled
          from app.clone_demo_building(${input.templateId}::uuid, ${from}::uuid[], ${to}::uuid[],
                 ${JSON.stringify(input.personas)}::jsonb,
                 make_interval(hours => ${input.ttlHours}), ${input.maxActiveCopies},
                 ${input.storyDate}::date)`,
    );
  } catch (error) {
    if (dbErrorInfo(error).hint === "demo_full") return { ok: false, code: "demo_full" };
    throw error;
  }
  const row = CloneRow.parse(rows[0]);
  return { ok: true, buildingId: row.building_id, recycled: row.recycled };
}

export interface ExpiredCopy {
  buildingId: string;
  userIds: string[];
}

const ExpiredRow = z.object({ building_id: z.uuid(), user_ids: z.array(z.uuid()) });

/** Expired copies, oldest first, with their persona users. */
export async function listExpiredDemoCopies(limit: number): Promise<ExpiredCopy[]> {
  const rows = await withJob(
    "demo.purge",
    (tx) =>
      tx.$queryRaw<unknown[]>`select building_id, user_ids from app.expired_demo_copies(${limit})`,
  );
  return z
    .array(ExpiredRow)
    .parse(rows)
    .map((row) => ({ buildingId: row.building_id, userIds: row.user_ids }));
}

/** Deletes one expired copy and everything in it; false if it is not one. */
export async function deleteDemoCopy(buildingId: string): Promise<boolean> {
  const rows = await withJob(
    "demo.purge",
    (tx) =>
      tx.$queryRaw<
        { deleted: boolean }[]
      >`select app.delete_demo_copy(${buildingId}::uuid) as deleted`,
  );
  return rows[0]?.deleted === true;
}

const RetentionRow = z.object({ ai_calls: z.number().int(), budget_counters: z.number().int() });

/** Deletes ledger rows and spend counters older than `days` (≥ 90, enforced in SQL). */
export async function purgeRetention(
  days: number,
): Promise<{ aiCalls: number; budgetCounters: number }> {
  const rows = await withJob(
    "retention",
    (tx) =>
      tx.$queryRaw<unknown[]>`select ai_calls, budget_counters
        from app.purge_retention(make_interval(days => ${days}))`,
  );
  const row = RetentionRow.parse(rows[0]);
  return { aiCalls: row.ai_calls, budgetCounters: row.budget_counters };
}

/**
 * The template's ingestion steps still waiting for a consumer (`pnpm
 * seed:demo` on preview/production files the corpus and then asks the
 * Worker to queue these). Steps of other buildings are never returned.
 */
export async function pendingTemplateSteps(templateId: string): Promise<StaleStep[]> {
  const rows = await withJob(
    "demo.template",
    (tx) =>
      tx.$queryRaw<unknown[]>`
        select s.document_id, s.building_id, s.content_version, s.step::text, s.actor_user_id
          from app.stale_ingest_steps(interval '0 seconds', interval '30 minutes', 5, 200) s
         where s.building_id = ${templateId}::uuid`,
  );
  return z
    .array(
      z.object({
        document_id: z.uuid(),
        building_id: z.uuid(),
        content_version: z.number().int(),
        step: IngestStepName,
        actor_user_id: z.uuid(),
      }),
    )
    .parse(rows)
    .map((row) => ({
      documentId: row.document_id,
      buildingId: row.building_id,
      contentVersion: row.content_version,
      step: row.step,
      actorUserId: row.actor_user_id,
    }));
}

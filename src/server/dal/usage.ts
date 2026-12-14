import "server-only";
import type { BoardViewer, BuildingMember } from "@/server/auth/guards";
import { withUser } from "@/server/db/rls";

/**
 * Usage of answers and other AI work (US-12, screen § 16). Amounts are
 * micro-USD. Never includes a question or an answer: per-member rows are
 * counts and cost only (privacy).
 */

export interface Allowance {
  limitMicroUsd: number;
  usedMicroUsd: number; // spent + reserved today
}

/** The viewer's own allowance today; before the first question the limit is the configured one. */
export async function getAllowance(
  viewer: BuildingMember,
  configuredLimitMicroUsd: number,
): Promise<Allowance> {
  return withUser(viewer, async (tx) => {
    const rows = await tx.$queryRaw<{ limit: bigint; used: bigint }[]>`
      select limit_micro_usd as limit, spent_micro_usd + reserved_micro_usd as used
        from public.budget_counters
       where scope = 'user_day' and user_id = ${viewer.userId}::uuid
         and period_start = (now() at time zone 'Europe/Prague')::date`;
    const row = rows[0];
    return row
      ? { limitMicroUsd: Number(row.limit), usedMicroUsd: Number(row.used) }
      : { limitMicroUsd: configuredLimitMicroUsd, usedMicroUsd: 0 };
  });
}

export interface DailyUse {
  day: string; // ISO date, Prague
  questions: number;
  costMicroUsd: number;
}

/** The viewer's own answers per day, last 30 days (owner usage list). */
export async function listMyDailyUse(viewer: BuildingMember): Promise<DailyUse[]> {
  return withUser(viewer, async (tx) => {
    const rows = await tx.$queryRaw<{ day: string; questions: bigint; cost: bigint }[]>`
      select to_char((created_at at time zone 'Europe/Prague')::date, 'YYYY-MM-DD') as day,
             count(*) as questions, coalesce(sum(cost_micro_usd), 0)::bigint as cost
        from public.ai_calls
       where user_id = ${viewer.userId}::uuid and building_id = ${viewer.buildingId}::uuid
         and purpose = 'chat' and status <> 'released'
         and created_at >= now() - interval '30 days'
       group by 1
       order by 1 desc`;
    return rows.map((r) => ({
      day: r.day,
      questions: Number(r.questions),
      costMicroUsd: Number(r.cost),
    }));
  });
}

export interface PurposeUse {
  purpose: string;
  calls: number;
  costMicroUsd: number;
}

export interface MemberUse {
  name: string;
  questions: number;
  costMicroUsd: number;
}

export interface BuildingUsage {
  month: { limitMicroUsd: number; usedMicroUsd: number };
  byPurpose: PurposeUse[];
  byMember: MemberUse[];
}

/** The building's month for the board: the meter, per purpose, per member. */
export async function getBuildingUsage(
  viewer: BoardViewer,
  configuredLimitMicroUsd: number,
): Promise<BuildingUsage> {
  return withUser(viewer, async (tx) => {
    const counter = await tx.$queryRaw<{ limit: bigint; used: bigint }[]>`
      select limit_micro_usd as limit, spent_micro_usd + reserved_micro_usd as used
        from public.budget_counters
       where scope = 'building_month' and building_id = ${viewer.buildingId}::uuid
         and period_start = date_trunc('month', now() at time zone 'Europe/Prague')::date`;
    const purposes = await tx.$queryRaw<{ purpose: string; calls: bigint; cost: bigint }[]>`
      select purpose::text as purpose, count(*) as calls,
             coalesce(sum(cost_micro_usd), 0)::bigint as cost
        from public.ai_calls
       where building_id = ${viewer.buildingId}::uuid and status <> 'released'
         and created_at >= date_trunc('month', now() at time zone 'Europe/Prague')
                           at time zone 'Europe/Prague'
       group by 1
       order by 3 desc`;
    const members = await tx.$queryRaw<{ userId: string; questions: bigint; cost: bigint }[]>`
      select user_id as "userId", count(*) as questions,
             coalesce(sum(cost_micro_usd), 0)::bigint as cost
        from public.ai_calls
       where building_id = ${viewer.buildingId}::uuid and purpose = 'chat'
         and status <> 'released' and user_id is not null
         and created_at >= date_trunc('month', now() at time zone 'Europe/Prague')
                           at time zone 'Europe/Prague'
       group by 1
       order by 3 desc`;
    const profiles = await tx.profile.findMany({
      where: { id: { in: members.map((m) => m.userId) } },
      select: { id: true, displayName: true },
    });
    const names = new Map(profiles.map((p) => [p.id, p.displayName]));
    const row = counter[0];
    return {
      month: row
        ? { limitMicroUsd: Number(row.limit), usedMicroUsd: Number(row.used) }
        : { limitMicroUsd: configuredLimitMicroUsd, usedMicroUsd: 0 },
      byPurpose: purposes.map((p) => ({
        purpose: p.purpose,
        calls: Number(p.calls),
        costMicroUsd: Number(p.cost),
      })),
      byMember: members.map((m) => ({
        name: names.get(m.userId) ?? "",
        questions: Number(m.questions),
        costMicroUsd: Number(m.cost),
      })),
    };
  });
}

/** The building's AI spend this month for the board's home ("AI tento měsíc 1,84 US$"). */
export async function getBuildingMonthSpend(viewer: BoardViewer): Promise<number> {
  const rows = await withUser(
    viewer,
    (tx) => tx.$queryRaw<{ used: bigint }[]>`
      select spent_micro_usd as used
        from public.budget_counters
       where scope = 'building_month' and building_id = ${viewer.buildingId}::uuid
         and period_start = date_trunc('month', now() at time zone 'Europe/Prague')::date`,
  );
  return Number(rows[0]?.used ?? 0);
}

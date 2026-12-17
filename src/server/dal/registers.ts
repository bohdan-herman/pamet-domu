import "server-only";
import type { Equipment, RuleTopic } from "@/lib/extraction";
import type { BoardViewer, BuildingMember } from "@/server/auth/guards";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import type { Tx } from "@/server/db/context";
import { withUser } from "@/server/db/rls";
import { audit } from "./audit";
import { likeWords } from "./search";

/**
 * Registers and deadlines (M4.7, US-07–09, 04-screens §§ 9–10). Rows come
 * from documents through derive; what a member sees is decided by RLS
 * (architecture § 6.1): owners get confirmed rows of documents they may
 * see, the board everything, and contracts are the board's only.
 */

const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const pending = (isBoard: boolean) => (isBoard ? {} : { reviewStatus: "confirmed" as const });

// ─── resolutions ───────────────────────────────────────────────────────────

export interface ResolutionDto {
  id: string;
  documentId: string;
  documentTitle: string;
  meetingDate: string | null;
  number: string;
  title: string;
  text: string;
  outcome: "adopted" | "rejected" | "unknown";
  votesFor: number | null;
  totalVotes: number | null;
  presentShare: number | null;
  topic: RuleTopic;
  supersededBy: { id: string; number: string; meetingDate: string | null } | null;
  sourcePage: number | null;
  charStart: number | null;
  charEnd: number | null;
  reviewStatus: "pending" | "confirmed" | "rejected";
}

export interface ResolutionFilters {
  topic?: RuleTopic;
  year?: number;
  /** Meetings on or after this ISO date (MCP list_resolutions). */
  since?: string;
  showSuperseded?: boolean;
  /**
   * Words that must all appear in the number, title or text (QA GAP-1),
   * ignoring case and diacritics; at most eight words are used.
   */
  q?: string;
}

/**
 * Ids of the building's resolutions whose number, title or text holds every
 * word, in any order, regardless of case and diacritics ("kolarne" finds "v
 * kolárně", QA-10); `%` and `_` are literal (QA-11). Runs under the
 * viewer's RLS like the list itself.
 */
async function resolutionMatches(tx: Tx, buildingId: string, q: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    select r.id::text as id
      from public.resolutions r
     where r.building_id = ${buildingId}::uuid
       and (select bool_and(lower(public.unaccent(concat_ws(' ', r.number, r.title, r.text)))
                            like '%' || w || '%')
              from unnest(${likeWords(q)}::text[]) w)`;
  return rows.map((row) => row.id);
}

/** Newest meeting first; the page groups them by meeting. At most 500 (C§5). */
export async function listResolutions(
  viewer: BuildingMember,
  filters: ResolutionFilters,
): Promise<ResolutionDto[]> {
  const rows = await withUser(viewer, async (tx) => {
    const matches = filters.q?.trim()
      ? await resolutionMatches(tx, viewer.buildingId, filters.q)
      : null;
    return tx.resolution.findMany({
      where: {
        buildingId: viewer.buildingId,
        ...pending(viewer.role === "board"),
        ...(matches ? { id: { in: matches } } : {}),
        ...(filters.topic ? { topic: filters.topic } : {}),
        ...(filters.year
          ? {
              meetingDate: {
                gte: new Date(Date.UTC(filters.year, 0, 1)),
                lt: new Date(Date.UTC(filters.year + 1, 0, 1)),
              },
            }
          : filters.since
            ? { meetingDate: { gte: new Date(`${filters.since}T00:00:00Z`) } }
            : {}),
        ...(filters.showSuperseded ? {} : { supersededById: null }),
      },
      orderBy: [{ meetingDate: "desc" }, { entityKey: "asc" }],
      take: 500,
      select: {
        id: true,
        documentId: true,
        meetingDate: true,
        number: true,
        title: true,
        text: true,
        outcome: true,
        votesFor: true,
        totalVotes: true,
        presentShare: true,
        topic: true,
        sourcePage: true,
        charStart: true,
        charEnd: true,
        reviewStatus: true,
        document: { select: { title: true } },
        supersededBy: { select: { id: true, number: true, meetingDate: true } },
      },
    });
  });
  return rows
    .map((r) => ({
      id: r.id,
      documentId: r.documentId,
      documentTitle: r.document.title,
      meetingDate: iso(r.meetingDate),
      number: r.number,
      title: r.title,
      text: r.text,
      outcome: r.outcome,
      votesFor: r.votesFor,
      totalVotes: r.totalVotes,
      presentShare: r.presentShare === null ? null : Number(r.presentShare),
      topic: r.topic,
      supersededBy: r.supersededBy
        ? { ...r.supersededBy, meetingDate: iso(r.supersededBy.meetingDate) }
        : null,
      sourcePage: r.sourcePage,
      charStart: r.charStart,
      charEnd: r.charEnd,
      reviewStatus: r.reviewStatus,
    }))
    .sort(byMeetingThenNumber);
}

export interface ResolutionLink {
  id: string;
  number: string;
  meetingDate: string | null;
}

export interface ResolutionDetail extends ResolutionDto {
  votesAgainst: number | null;
  votesAbstain: number | null;
  /** Older resolutions this one replaced, newest first. */
  supersedes: ResolutionLink[];
  /** The resolutions that replaced this one, in order, up to the one in force. */
  supersededChain: ResolutionLink[];
  /** The resolution's wording on its source page (the verified quote). */
  quote: string | null;
}

const MAX_CHAIN = 10;
const MAX_QUOTE = 2_000;

/**
 * One resolution with its votes, its supersession history both ways and
 * the quote from its minutes (MCP get_resolution). Everything is read
 * under RLS in one transaction: a link to a resolution the viewer may not
 * see is left out, and an id she may not see is not found.
 */
export async function getResolution(
  viewer: BuildingMember,
  id: string,
): Promise<ResolutionDetail | null> {
  return withUser(viewer, async (tx) => {
    const visible = { buildingId: viewer.buildingId, ...pending(viewer.role === "board") };
    const link = { id: true, number: true, meetingDate: true, supersededById: true } as const;
    const r = await tx.resolution.findFirst({
      where: { id, ...visible },
      select: {
        id: true,
        documentId: true,
        meetingDate: true,
        number: true,
        title: true,
        text: true,
        outcome: true,
        votesFor: true,
        votesAgainst: true,
        votesAbstain: true,
        totalVotes: true,
        presentShare: true,
        topic: true,
        sourcePage: true,
        charStart: true,
        charEnd: true,
        reviewStatus: true,
        supersededById: true,
        document: { select: { title: true } },
        supersedes: { where: visible, select: link, orderBy: { meetingDate: "desc" } },
      },
    });
    if (!r) return null;

    const chain: ResolutionLink[] = [];
    let next = r.supersededById;
    while (next && chain.length < MAX_CHAIN && !chain.some((c) => c.id === next)) {
      const row = await tx.resolution.findFirst({ where: { id: next, ...visible }, select: link });
      if (!row) break;
      chain.push({ id: row.id, number: row.number, meetingDate: iso(row.meetingDate) });
      next = row.supersededById;
    }

    let quote: string | null = null;
    if (r.sourcePage !== null && r.charStart !== null && r.charEnd !== null) {
      const page = await tx.documentPage.findFirst({
        where: { documentId: r.documentId, buildingId: viewer.buildingId, pageNo: r.sourcePage },
        select: { text: true },
      });
      quote = page?.text.slice(r.charStart, Math.min(r.charEnd, r.charStart + MAX_QUOTE)) || null;
    }

    const first = chain[0];
    return {
      id: r.id,
      documentId: r.documentId,
      documentTitle: r.document.title,
      meetingDate: iso(r.meetingDate),
      number: r.number,
      title: r.title,
      text: r.text,
      outcome: r.outcome,
      votesFor: r.votesFor,
      votesAgainst: r.votesAgainst,
      votesAbstain: r.votesAbstain,
      totalVotes: r.totalVotes,
      presentShare: r.presentShare === null ? null : Number(r.presentShare),
      topic: r.topic,
      supersededBy: first ?? null,
      sourcePage: r.sourcePage,
      charStart: r.charStart,
      charEnd: r.charEnd,
      reviewStatus: r.reviewStatus,
      supersedes: r.supersedes.map((s) => ({
        id: s.id,
        number: s.number,
        meetingDate: iso(s.meetingDate),
      })),
      supersededChain: chain,
      quote,
    };
  });
}

/** Numbers sort naturally within a meeting ("2" before "10"). */
function byMeetingThenNumber(a: ResolutionDto, b: ResolutionDto): number {
  if (a.meetingDate !== b.meetingDate)
    return (b.meetingDate ?? "").localeCompare(a.meetingDate ?? "");
  return a.number.localeCompare(b.number, "cs", { numeric: true });
}

// ─── contracts (board only) ────────────────────────────────────────────────

export interface ContractDto {
  id: string;
  documentId: string;
  counterpartyName: string;
  subject: string | null;
  priceMinor: number | null;
  pricePeriod: "one_off" | "monthly" | "quarterly" | "yearly" | null;
  vatIncluded: boolean | null;
  startDate: string | null;
  endDate: string | null;
  noticePeriod: { amount: number; unit: "days" | "months" | "years" } | null;
  autoRenewal: boolean | null;
  nextNoticeOn: string | null;
  sourcePage: number | null;
  reviewStatus: "pending" | "confirmed" | "rejected";
}

/** Nearest notice date first (04-screens § 9.2). */
export async function listContracts(board: BoardViewer): Promise<ContractDto[]> {
  const rows = await withUser(board, (tx) =>
    tx.contract.findMany({
      where: { buildingId: board.buildingId, document: { deletedAt: null } },
      orderBy: [{ nextNoticeOn: { sort: "asc", nulls: "last" } }, { counterpartyName: "asc" }],
      take: 500,
    }),
  );
  return rows.map((c) => ({
    id: c.id,
    documentId: c.documentId,
    counterpartyName: c.counterpartyName,
    subject: c.subject,
    priceMinor: c.priceMinor === null ? null : Number(c.priceMinor),
    pricePeriod: c.pricePeriod,
    vatIncluded: c.vatIncluded,
    startDate: iso(c.startDate),
    endDate: iso(c.endDate),
    noticePeriod:
      c.noticePeriodAmount !== null &&
      (c.noticePeriodUnit === "days" ||
        c.noticePeriodUnit === "months" ||
        c.noticePeriodUnit === "years")
        ? { amount: c.noticePeriodAmount, unit: c.noticePeriodUnit }
        : null,
    autoRenewal: c.autoRenewal,
    nextNoticeOn: iso(c.nextNoticeOn),
    sourcePage: c.sourcePage,
    reviewStatus: c.reviewStatus,
  }));
}

// ─── inspections ───────────────────────────────────────────────────────────

export interface InspectionDto {
  id: string;
  documentId: string;
  documentTitle: string;
  equipment: Equipment;
  performedOn: string;
  result: "pass" | "pass_with_defects" | "fail" | "unknown";
  nextDueOn: string | null;
  defectsCount: number;
  sourcePage: number | null;
  reviewStatus: "pending" | "confirmed" | "rejected";
}

/** Latest first; the page keeps the newest per equipment for its rows. */
export async function listInspections(viewer: BuildingMember): Promise<InspectionDto[]> {
  const rows = await withUser(viewer, (tx) =>
    tx.inspection.findMany({
      where: { buildingId: viewer.buildingId, ...pending(viewer.role === "board") },
      orderBy: [{ performedOn: "desc" }],
      take: 500,
      select: {
        id: true,
        documentId: true,
        equipment: true,
        performedOn: true,
        result: true,
        nextDueOn: true,
        defectsCount: true,
        sourcePage: true,
        reviewStatus: true,
        document: { select: { title: true } },
      },
    }),
  );
  return rows.map((i) => ({
    id: i.id,
    documentId: i.documentId,
    documentTitle: i.document.title,
    equipment: i.equipment,
    performedOn: iso(i.performedOn) ?? "",
    result: i.result,
    nextDueOn: iso(i.nextDueOn),
    defectsCount: i.defectsCount,
    sourcePage: i.sourcePage,
    reviewStatus: i.reviewStatus,
  }));
}

// ─── deadlines ─────────────────────────────────────────────────────────────

export interface ObligationDto {
  id: string;
  source:
    | "inspection_due"
    | "defect_fix"
    | "contract_notice"
    | "contract_end"
    | "resolution_task"
    | "manual";
  title: string;
  detail: string | null;
  dueOn: string;
  status: "open" | "done" | "dismissed";
  visibility: "board" | "owners";
  reviewStatus: "pending" | "confirmed" | "rejected";
  completedAt: string | null;
  document: { id: string; title: string; page: number | null } | null;
  /** The board member taking care of it (board views only; owners never get a name). */
  assignee: { id: string; name: string } | null;
}

/**
 * Deadlines of the building (US-09). Owners get what RLS gives them:
 * confirmed, marked for owners, from documents they may see. The board
 * sees pending ones too (they show as "Ke kontrole").
 */
interface ObligationFilter {
  openOnly?: boolean;
  dueBefore?: string;
  withDismissed?: boolean;
}

function obligationWhere(viewer: BuildingMember, options: ObligationFilter) {
  const board = viewer.role === "board";
  return {
    buildingId: viewer.buildingId,
    status: options.openOnly
      ? ("open" as const)
      : options.withDismissed && board
        ? undefined
        : { not: "dismissed" as const },
    reviewStatus: { not: "rejected" as const },
    ...(options.dueBefore ? { dueOn: { lte: new Date(`${options.dueBefore}T00:00:00Z`) } } : {}),
    OR: [{ documentId: null }, { document: { deletedAt: null } }],
  };
}

export async function listObligations(
  viewer: BuildingMember,
  options: ObligationFilter & { limit?: number } = {},
): Promise<ObligationDto[]> {
  const board = viewer.role === "board";
  const { rows, names } = await withUser(viewer, async (tx) => {
    const rows = await tx.obligation.findMany({
      where: obligationWhere(viewer, options),
      orderBy: [{ dueOn: "asc" }, { id: "asc" }],
      take: options.limit ?? 500,
      select: {
        id: true,
        source: true,
        title: true,
        detail: true,
        dueOn: true,
        status: true,
        visibility: true,
        reviewStatus: true,
        completedAt: true,
        pageNo: true,
        assigneeId: true,
        document: { select: { id: true, title: true } },
      },
    });
    const assigneeIds = board
      ? [...new Set(rows.flatMap((o) => (o.assigneeId ? [o.assigneeId] : [])))]
      : [];
    const profiles =
      assigneeIds.length > 0
        ? await tx.profile.findMany({
            where: { id: { in: assigneeIds } },
            select: { id: true, displayName: true },
          })
        : [];
    return { rows, names: new Map(profiles.map((p) => [p.id, p.displayName])) };
  });
  return rows.map((o) => ({
    id: o.id,
    source: o.source,
    title: o.title,
    detail: o.detail,
    dueOn: iso(o.dueOn) ?? "",
    status: o.status,
    visibility: o.visibility === "owners" ? "owners" : "board",
    reviewStatus: o.reviewStatus,
    completedAt: o.completedAt?.toISOString() ?? null,
    document: o.document ? { ...o.document, page: o.pageNo } : null,
    assignee:
      board && o.assigneeId ? { id: o.assigneeId, name: names.get(o.assigneeId) ?? "" } : null,
  }));
}

export type ObligationChange = { ok: true } | { ok: false; code: "not_found" };

/**
 * [Hotovo], [Vrátit], [Skrýt] for one or many deadlines. RLS decides which
 * rows the update reaches (the board's, of its building); only those whose
 * status actually changed are audited and counted (QA-06): an id of another
 * building, or one already in that status, leaves no audit entry. Nothing
 * updated ⇒ not_found.
 */
export async function setObligationStatus(
  board: BoardViewer,
  input: { obligationIds: string[]; status: "open" | "done" | "dismissed" },
): Promise<{ ok: true; changed: number } | { ok: false; code: "not_found" }> {
  return withUser(board, async (tx) => {
    const where = { id: { in: input.obligationIds }, buildingId: board.buildingId };
    const before = await tx.obligation.findMany({ where, select: { id: true, status: true } });
    const updated = await tx.obligation.updateManyAndReturn({
      where,
      data: { status: input.status, completedAt: input.status === "done" ? new Date() : null },
      select: { id: true },
    });
    if (updated.length === 0) return { ok: false, code: "not_found" };
    const previous = new Map(before.map((o) => [o.id, o.status]));
    const changed = updated.filter(({ id }) => previous.get(id) !== input.status);
    for (const { id } of changed) {
      await audit(tx, {
        buildingId: board.buildingId,
        action: "obligation.status",
        target: { type: "obligation", id },
        metadata: { status: input.status },
      });
    }
    return { ok: true, changed: changed.length };
  });
}

/**
 * "Přiřadit" (C§25): an active board member of the building, or nobody.
 * RLS refuses anyone else, so a forged id changes nothing.
 */
export async function assignObligation(
  board: BoardViewer,
  input: { obligationId: string; assigneeId: string | null },
): Promise<ObligationChange> {
  try {
    return await withUser(board, async (tx) => {
      const updated = await tx.obligation.updateMany({
        where: { id: input.obligationId, buildingId: board.buildingId },
        data: { assigneeId: input.assigneeId },
      });
      if (updated.count === 0) return { ok: false, code: "not_found" };
      await audit(tx, {
        buildingId: board.buildingId,
        action: "obligation.assign",
        target: { type: "obligation", id: input.obligationId },
        metadata: { assigned: input.assigneeId !== null },
      });
      return { ok: true };
    });
  } catch (error) {
    if (dbErrorInfo(error).sqlState === SQLSTATE.insufficientPrivilege) {
      return { ok: false, code: "not_found" };
    }
    throw error;
  }
}

/** "Odložit…" (C§25): a new due date, kept from now on; the deadline stays open. */
export async function postponeObligation(
  board: BoardViewer,
  input: { obligationId: string; dueOn: string },
): Promise<ObligationChange> {
  return withUser(board, async (tx) => {
    const updated = await tx.obligation.updateMany({
      where: { id: input.obligationId, buildingId: board.buildingId },
      data: {
        dueOn: new Date(`${input.dueOn}T00:00:00Z`),
        // Re-deriving the document's registers keeps this date (QA-07).
        dueOnSetByBoard: true,
        status: "open",
        completedAt: null,
      },
    });
    if (updated.count === 0) return { ok: false, code: "not_found" };
    await audit(tx, {
      buildingId: board.buildingId,
      action: "obligation.postpone",
      target: { type: "obligation", id: input.obligationId },
    });
    return { ok: true };
  });
}

/** "Přidat termín ručně" (04-screens § 10): confirmed at once, the board wrote it. */
export async function createObligation(
  board: BoardViewer,
  input: { title: string; dueOn: string; visibility: "board" | "owners" },
): Promise<{ ok: true; id: string }> {
  return withUser(board, async (tx) => {
    const created = await tx.obligation.create({
      data: {
        buildingId: board.buildingId,
        source: "manual",
        title: input.title,
        dueOn: new Date(`${input.dueOn}T00:00:00Z`),
        visibility: input.visibility,
        reviewStatus: "confirmed",
        createdById: board.userId,
      },
      select: { id: true },
    });
    await audit(tx, {
      buildingId: board.buildingId,
      action: "obligation.create",
      target: { type: "obligation", id: created.id },
      metadata: { visibility: input.visibility },
    });
    return { ok: true, id: created.id };
  });
}

// ─── home ──────────────────────────────────────────────────────────────────

export interface HomeSummary {
  hasDocuments: boolean;
  deadlines: ObligationDto[];
  moreDeadlines: number;
  toReview: number;
  latestResolutions: ResolutionDto[];
}

/** Deadlines the home lists before "a dalších N". */
const HOME_DEADLINES = 8;

/** The building home's sections (04-screens § 3), each one query, run in parallel. */
export async function loadHomeSummary(viewer: BuildingMember, today: string): Promise<HomeSummary> {
  const in30 = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const due = { openOnly: true, dueBefore: in30 };
  const [hasDocuments, deadlines, dueCount, toReview, latest] = await Promise.all([
    withUser(viewer, (tx) =>
      tx.document.count({ where: { buildingId: viewer.buildingId, deletedAt: null }, take: 1 }),
    ),
    listObligations(viewer, { ...due, limit: HOME_DEADLINES }),
    // The real count behind "a dalších N" (04-screens § 3: 200 → "a dalších 186").
    withUser(viewer, (tx) => tx.obligation.count({ where: obligationWhere(viewer, due) })),
    viewer.role === "board"
      ? withUser(viewer, (tx) =>
          tx.document.count({
            where: { buildingId: viewer.buildingId, deletedAt: null, status: "review" },
          }),
        )
      : Promise.resolve(0),
    listResolutions(viewer, {}),
  ]);
  return {
    hasDocuments: hasDocuments > 0,
    deadlines,
    moreDeadlines: Math.max(0, dueCount - deadlines.length),
    toReview,
    latestResolutions: latest.filter((r) => r.reviewStatus === "confirmed").slice(0, 3),
  };
}

export interface NavMarks {
  /** Documents waiting in the review queue (the board; 0 for owners). */
  toReview: number;
  /** Whether an open deadline the viewer may see is past due. */
  overdue: boolean;
}

/**
 * The sidebar's marks (C§19; design review M8, m-11): the review count on
 * "Ke kontrole" and the overdue dot on "Termíny" — two small counts in one
 * signed-context transaction, run by the building layout.
 */
export async function loadNavMarks(viewer: BuildingMember, today: string): Promise<NavMarks> {
  const board = viewer.role === "board";
  return withUser(viewer, async (tx) => {
    const [toReview, overdue] = await Promise.all([
      board
        ? tx.document.count({
            where: { buildingId: viewer.buildingId, deletedAt: null, status: "review" },
          })
        : Promise.resolve(0),
      tx.obligation.count({
        where: {
          buildingId: viewer.buildingId,
          status: "open",
          reviewStatus: { not: "rejected" },
          dueOn: { lt: new Date(`${today}T00:00:00Z`) },
          OR: [{ documentId: null }, { document: { deletedAt: null } }],
        },
        take: 1,
      }),
    ]);
    return { toReview, overdue: overdue > 0 };
  });
}

import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { BuildingMember } from "@/server/auth/guards";
import type { Tx } from "@/server/db/context";
import { withUser } from "@/server/db/rls";
import { toVectorLiteral } from "@/server/retrieval/embed";
import type { DocType, Visibility } from "@/lib/documents";

/**
 * Hybrid retrieval (ADR 0009, architecture § 10): an exact cosine scan and
 * a full-text search over one building's chunks, fused with reciprocal rank
 * fusion in one statement. It runs as app_user under RLS, so every branch
 * ranks only the chunks the viewer may see: a board-only passage is never a
 * candidate for an owner, whatever the question says.
 */
export const RETRIEVAL_LIMIT = 8;
const BRANCH_LIMIT = 40;
const RRF_K = 60;
const SUPERSEDED_WEIGHT = 0.5;
const MAX_TERMS = 16;

export interface RetrievedPassage {
  chunkId: string;
  documentId: string;
  title: string;
  docType: DocType;
  documentDate: string | null; // ISO date
  visibility: Visibility;
  unitId: string | null;
  unitLabel: string | null;
  published: boolean;
  superseded: boolean;
  pageFrom: number;
  pageTo: number;
  charStart: number;
  charEnd: number;
  heading: string | null;
  text: string;
  /** Texts of pages pageFrom..pageTo: citations point at a page and offsets in it. */
  pageTexts: string[] | null;
  similarity: number | null;
  ftsRank: number | null;
  score: number;
}

// Function words that would make every chunk a full-text hit. Compared after
// the same folding as the words (lower case, no diacritics).
const STOPWORDS = new Set(
  (
    "a i k o s u v z na se si je to ze za do po pro pri jak co kdo mam muzu muze lze jsem jsou " +
    "byt by aby ale nebo ten ta ty tento tato toto ktere ktery ktera jake jaky jaka kde kdy proc " +
    "mi me mne muj moje nas nase ve od ke bez nad pod pred mezi take jen uz jeste tak nez jestli " +
    "zda ma mit musi musim smi smim nam vam jsme jste tu tam the an of in on for is are can my we " +
    "our what who how when where which does be it this that with may must and or not no"
  ).split(" "),
);

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * The full-text side of a question as a tsquery: content words joined with
 * OR, longer words as prefixes (Postgres has no Czech stemmer, so
 * "klimatizaci" searches `klimatiz:*`). Letters and digits only, so the
 * string is always a valid tsquery; "" when nothing is left.
 */
export function ftsQuery(question: string): string {
  const words = fold(question).match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = new Set<string>();
  for (const word of words) {
    if (word.length < 2 || STOPWORDS.has(word)) continue;
    if (word.length >= 6) terms.add(`${word.slice(0, Math.max(5, word.length - 3))}:*`);
    else if (word.length >= 4) terms.add(`${word.slice(0, word.length - 1)}:*`);
    else terms.add(word);
    if (terms.size === MAX_TERMS) break;
  }
  return [...terms].join(" | ");
}

/**
 * Whose eyes the passages are for, when that is not the viewer: a drafted
 * reply searches as the board but only among what the request's author may
 * open (B-2). `all` = the author is on the board; otherwise published
 * owners' documents and the author's own units' letters. With
 * `boardDocuments` the board opted in to its own documents as well (board
 * only, unpublished), but never another unit's letters: those carry a
 * neighbour's personal data (design re-check N-5).
 */
export type Audience = { all: true } | { all: false; unitIds: string[]; boardDocuments?: boolean };

const audienceFilter = (audience: Audience | undefined): Prisma.Sql => {
  if (!audience || audience.all) return Prisma.empty;
  if (audience.boardDocuments) {
    return Prisma.sql` and (c.visibility <> 'unit'
        or c.unit_id = any(${audience.unitIds}::uuid[]))`;
  }
  return Prisma.sql` and c.published and (c.visibility = 'owners'
        or (c.visibility = 'unit' and c.unit_id = any(${audience.unitIds}::uuid[])))`;
};

/** Whether a passage is one the audience may open (the same rule as the filter). */
export const audienceSees = (audience: Audience, passage: RetrievedPassage): boolean =>
  audience.all ||
  (passage.published &&
    (passage.visibility === "owners" ||
      (passage.visibility === "unit" &&
        passage.unitId !== null &&
        audience.unitIds.includes(passage.unitId))));

/** The retrieval statement; exported for the EXPLAIN ANALYZE snapshot test. */
export function hybridSearchSql(args: {
  buildingId: string;
  vector: number[];
  tsquery: string;
  limit: number;
  audience?: Audience;
}): Prisma.Sql {
  const only = audienceFilter(args.audience);
  return Prisma.sql`
    with q as (
      select ${toVectorLiteral(args.vector)}::halfvec(1024) as v,
             to_tsquery('public.cs_simple', ${args.tsquery}) as tq
    ),
    vec as (
      select c.id, 1 - (c.embedding <=> q.v) as sim,
             row_number() over (order by c.embedding <=> q.v) as r
        from public.chunks c, q
       where c.building_id = ${args.buildingId}::uuid and c.embedding is not null${only}
       order by c.embedding <=> q.v
       limit ${BRANCH_LIMIT}::int
    ),
    fts as (
      select c.id, ts_rank_cd(c.tsv, q.tq) as rank,
             row_number() over (order by ts_rank_cd(c.tsv, q.tq) desc) as r
        from public.chunks c, q
       where c.building_id = ${args.buildingId}::uuid and c.tsv @@ q.tq${only}
       order by ts_rank_cd(c.tsv, q.tq) desc
       limit ${BRANCH_LIMIT}::int
    ),
    fused as (
      select id, sum(score) as score, max(sim) as sim, max(rank) as rank
        from (select id, 1.0 / (${RRF_K}::int + r) as score, sim, null::real as rank from vec
              union all
              select id, 1.0 / (${RRF_K}::int + r) as score, null::float8 as sim, rank from fts) u
       group by id
    )
    select c.id as "chunkId", c.document_id as "documentId", d.title, d.doc_type as "docType",
           to_char(d.document_date, 'YYYY-MM-DD') as "documentDate",
           c.visibility::text as visibility, c.unit_id as "unitId", un.label as "unitLabel",
           c.published, c.superseded,
           c.page_from as "pageFrom", c.page_to as "pageTo", c.char_start as "charStart",
           c.char_end as "charEnd", c.heading, c.text,
           (select array_agg(p.text order by p.page_no) from public.document_pages p
             where p.document_id = c.document_id
               and p.page_no between c.page_from and c.page_to) as "pageTexts",
           f.sim::float8 as similarity, f.rank::float8 as "ftsRank",
           (f.score * case when c.superseded then ${SUPERSEDED_WEIGHT}::float8 else 1 end)::float8 as score
      from fused f
      join public.chunks c on c.id = f.id
      join public.documents d on d.id = c.document_id and d.deleted_at is null
      left join public.units un on un.id = d.unit_id
     order by score desc, c.id
     limit ${args.limit}::int`;
}

/**
 * The passages for one question, in a transaction the caller holds (the
 * chat stores the question in the same one). Only passages above the
 * relevance floor are returned: a full-text hit, or a cosine similarity of
 * at least `minSimilarity`. No passage ⇒ the chat answers "not found"
 * without a model call (ADR 0008).
 */
export async function searchInTx(
  tx: Tx,
  viewer: BuildingMember,
  query: {
    question: string;
    vector: number[];
    minSimilarity: number;
    limit?: number;
    audience?: Audience;
  },
): Promise<RetrievedPassage[]> {
  const rows = await tx.$queryRaw<RetrievedPassage[]>(
    hybridSearchSql({
      buildingId: viewer.buildingId,
      vector: query.vector,
      tsquery: ftsQuery(query.question),
      limit: query.limit ?? RETRIEVAL_LIMIT,
      audience: query.audience,
    }),
  );
  return rows.filter(
    (row) =>
      (row.ftsRank !== null && row.ftsRank > 0) ||
      (row.similarity !== null && row.similarity >= query.minSimilarity),
  );
}

/** Retrieval on its own (tests, the MCP search tool). */
export function searchPassages(
  viewer: BuildingMember,
  query: { question: string; vector: number[]; minSimilarity: number; limit?: number },
): Promise<RetrievedPassage[]> {
  return withUser(viewer, (tx) => searchInTx(tx, viewer, query));
}

/** How many documents retrieval searched for this viewer (the lens sentence). */
export async function countSearchableDocuments(tx: Tx, viewer: BuildingMember): Promise<number> {
  return tx.document.count({
    where: { buildingId: viewer.buildingId, deletedAt: null, status: { in: ["review", "ready"] } },
  });
}

/** At most this much of a page is highlighted from a link. */
const MAX_HIGHLIGHT = 4_000;

/**
 * The text a citation link highlights (`?page=3&hl=120-480`): read from the
 * page under RLS, so a link can only ever mark text its reader may see.
 */
export async function getPageExcerpt(
  viewer: BuildingMember,
  documentId: string,
  page: number,
  range: { start: number; end: number },
): Promise<string | null> {
  if (range.end <= range.start || range.end - range.start > MAX_HIGHLIGHT) return null;
  const row = await withUser(viewer, (tx) =>
    tx.documentPage.findFirst({
      where: { documentId, buildingId: viewer.buildingId, pageNo: page },
      select: { text: true },
    }),
  );
  const excerpt = row?.text.slice(range.start, range.end).trim();
  return excerpt ? excerpt : null;
}

/** What the MCP `fetch` tool returns for one id (architecture § 9.4). */
export interface SourceText {
  id: string;
  documentId: string;
  title: string;
  docType: DocType;
  documentDate: string | null; // ISO date
  visibility: Visibility;
  superseded: boolean;
  /** The first page of `text`. */
  page: number;
  /** How the text was obtained: the PDF's text layer or an AI transcription. */
  textSource: "pdf_text" | "ai_transcription" | "mixed";
  text: string;
  /** More text exists than `maxChars` allowed. */
  truncated: boolean;
}

/**
 * The text behind a search result (a chunk id: the pages it spans) or a
 * whole document (a document id: pages from the first, up to `maxChars`).
 * Read under RLS, so an id the viewer may not see is simply not found.
 */
export async function getSourceText(
  viewer: BuildingMember,
  id: string,
  maxChars: number,
): Promise<SourceText | null> {
  return withUser(viewer, async (tx) => {
    const chunk = await tx.chunk.findFirst({
      where: { id, buildingId: viewer.buildingId, document: { deletedAt: null } },
      select: { documentId: true, superseded: true, pageFrom: true, pageTo: true },
    });
    const documentId = chunk?.documentId ?? id;
    const document = await tx.document.findFirst({
      where: {
        id: documentId,
        buildingId: viewer.buildingId,
        deletedAt: null,
        status: { in: ["review", "ready"] },
      },
      select: { title: true, docType: true, documentDate: true, visibility: true },
    });
    if (!document) return null;
    const pages = await tx.documentPage.findMany({
      where: {
        documentId,
        buildingId: viewer.buildingId,
        ...(chunk ? { pageNo: { gte: chunk.pageFrom, lte: chunk.pageTo } } : {}),
      },
      orderBy: { pageNo: "asc" },
      take: chunk ? undefined : 200,
      select: { pageNo: true, text: true, textSource: true },
    });
    const first = pages[0];
    if (!first) return null;
    const full = pages.map((p) => p.text).join("\n\n");
    const sources = new Set(pages.map((p) => p.textSource));
    return {
      id,
      documentId,
      title: document.title,
      docType: document.docType,
      documentDate: document.documentDate?.toISOString().slice(0, 10) ?? null,
      visibility: document.visibility,
      superseded: chunk?.superseded ?? false,
      page: first.pageNo,
      textSource: sources.size > 1 ? "mixed" : first.textSource,
      text: full.slice(0, maxChars),
      truncated: full.length > maxChars,
    };
  });
}

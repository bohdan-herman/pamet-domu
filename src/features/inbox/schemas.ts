import { z } from "zod";
import {
  BODY_MAX,
  REPLY_CITATIONS_MAX,
  REQUEST_CATEGORIES,
  REQUEST_STATUSES,
  SUBJECT_MAX,
} from "@/lib/inbox";

export const RequestStatus = z.enum(REQUEST_STATUSES);
export const RequestSubject = z.string().trim().min(3).max(SUBJECT_MAX);
export const RequestBody = z.string().trim().min(1).max(BODY_MAX);
export const RequestCategory = z.enum(REQUEST_CATEGORIES);

/** Filters in the inbox URL (`?status=open&category=repair`); anything else means none. */
export const InboxSearch = z.object({
  status: z
    .enum([...REQUEST_STATUSES, "all"])
    .optional()
    .catch(undefined),
  category: RequestCategory.optional().catch(undefined),
});
export type InboxSearch = z.infer<typeof InboxSearch>;

/** [Nový požadavek] (04-screens § 11, architecture § 9.1). */
export const CreateRequestInput = z.object({
  buildingId: z.uuid(),
  subject: RequestSubject,
  category: RequestCategory,
  body: RequestBody,
  idempotencyKey: z.uuid(),
});

/** A source of a drafted reply as the client holds it; the server re-checks it. */
export const ClaimedCitation = z.object({
  n: z.number().int().min(1).max(99),
  chunkId: z.uuid(),
  page: z.number().int().min(1).max(10_000),
  charStart: z.number().int().min(0),
  charEnd: z.number().int().min(1),
  quote: z.string().min(1).max(8_000),
});

/**
 * A message in a thread (architecture § 9.1 `Reply`). An unedited AI draft
 * is sent only after the board member confirmed it (C§24 send rule).
 */
export const ReplyInput = z
  .object({
    buildingId: z.uuid(),
    requestId: z.uuid(),
    text: RequestBody,
    citations: z.array(ClaimedCitation).max(REPLY_CITATIONS_MAX).default([]),
    aiDrafted: z.boolean().default(false),
    aiEdited: z.boolean().default(false),
    confirmed: z.boolean().default(false),
    statusAfter: RequestStatus.nullable().default(null),
  })
  .refine((v) => !v.aiDrafted || v.aiEdited || v.confirmed, { path: ["confirmed"] });

/** Status or category from the thread header (board). */
export const UpdateRequestInput = z
  .object({
    buildingId: z.uuid(),
    requestId: z.uuid(),
    status: RequestStatus.optional(),
    category: RequestCategory.optional(),
  })
  .refine((v) => v.status !== undefined || v.category !== undefined);

export const MarkReadInput = z.object({ buildingId: z.uuid(), requestId: z.uuid() });

export const LoadMoreRequestsInput = z.object({
  buildingId: z.uuid(),
  cursor: z.string().min(1).max(200),
  search: InboxSearch,
});

/** Body of POST /api/b/:building/requests/:id/draft, with the path's ids. */
export const DraftRequest = z.object({
  buildingId: z.uuid(),
  requestId: z.uuid(),
  idempotencyKey: z.uuid(),
  locale: z.enum(["cs", "en"]),
  /** Search documents the request's author cannot open too (B-2; flagged in the composer). */
  includeHidden: z.boolean().default(false),
});

/** [Nové oznámení] (04-screens § 11, US-15). */
export const PublishAnnouncementInput = z.object({
  buildingId: z.uuid(),
  title: z.string().trim().min(1).max(SUBJECT_MAX),
  body: RequestBody,
  validUntil: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
  /** Publishing an assistant's draft (M6). */
  draftId: z.uuid().optional(),
});

export const DiscardDraftInput = z.object({ buildingId: z.uuid(), draftId: z.uuid() });

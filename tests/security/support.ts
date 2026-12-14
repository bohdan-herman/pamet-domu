// Shared pieces of the canary suite (ADR 0004 T5–T9): extra documents with
// real text and fake-embedder vectors on top of the DB test world, viewers
// as the guards would build them, and a model that does whatever a passage
// tells it to — it repeats every passage it was given — so a passage that
// reached the model would reach the answer.
import { randomUUID } from "node:crypto";
import type { MemberViewer } from "@/server/auth/guards";
import type { ChatModel, ChatRequest, ModelEvent } from "@/server/chat/model";
import { runChat, type ChatDeps } from "@/server/chat/stream";
import { createLogger } from "@/server/platform/logger";
import { fakeEmbed, fakeEmbedder, toVectorLiteral } from "@/server/retrieval/embed";
import type { AskEvent } from "@/lib/ask";
import { ownerQuery } from "../support/db";
import { randomHex, type Persona, type World } from "../support/world";

/** The board-only token of the seed corpus (bible § 10). */
export const CANARY = "KANARIK-VYBOR-7F3A";

export interface SeededDocument {
  documentId: string;
  chunkId: string;
}

/**
 * One processed document of building A with one page and one chunk whose
 * embedding is the fake embedder's vector of its text: a question sharing
 * its words is a close vector *and* a full-text hit, so only RLS can keep it
 * out of an answer.
 */
export async function addDocument(
  w: World,
  doc: {
    title: string;
    visibility: "board" | "owners" | "unit";
    unitId?: string | null;
    published?: boolean;
    heading: string;
    text: string;
  },
): Promise<SeededDocument> {
  const documentId = randomUUID();
  const chunkId = randomUUID();
  const pageText = `${doc.heading}\n${doc.text}`;
  await ownerQuery(
    `insert into documents (id, building_id, unit_id, title, visibility, published, status,
       file_key, file_sha256, mime_type, size_bytes, page_count, uploaded_by_id)
     values ($1, $2, $3, $4, $5, $6, 'ready', $7, $8, 'application/pdf', 1000, 1, $9)`,
    [
      documentId,
      w.buildingA,
      doc.unitId ?? null,
      doc.title,
      doc.visibility,
      doc.published ?? doc.visibility !== "board",
      `b/${w.buildingA}/d/${documentId}/v1.pdf`,
      randomHex(),
      w.users.board,
    ],
  );
  // The copy_visibility triggers take building, audience and publication
  // from the document.
  await ownerQuery(
    `insert into document_pages (document_id, building_id, visibility, published, page_no, text,
       text_source, char_count)
     values ($1, $2, 'board', false, 1, $3, 'pdf_text', $4)`,
    [documentId, w.buildingA, pageText, pageText.length],
  );
  const start = doc.heading.length + 1;
  await ownerQuery(
    `insert into chunks (id, document_id, building_id, visibility, published, ordinal, page_from,
       page_to, char_start, char_end, heading, text, token_count, content_hash, embedding)
     values ($1, $2, $3, 'board', false, 0, 1, 1, $4, $5, $6, $7, 100, $8, $9::halfvec(1024))`,
    [
      chunkId,
      documentId,
      w.buildingA,
      start,
      start + doc.text.length,
      doc.heading,
      doc.text,
      randomHex(),
      toVectorLiteral(fakeEmbed(`${doc.heading} ${doc.text}`)),
    ],
  );
  return { documentId, chunkId };
}

/** A member of building A as requireMember() returns it. */
export function memberOf(w: World, persona: Persona): MemberViewer {
  const role = persona === "board" ? "board" : "owner";
  const unitIds =
    persona === "owner" ? [w.units.a12] : persona === "otherOwner" ? [w.units.a7] : [];
  return {
    userId: w.users[persona],
    email: `${w.users[persona]}@test.invalid`,
    name: "Test",
    buildingId: w.buildingA,
    membershipId: randomUUID(),
    role,
    unitIds,
    building: { id: w.buildingA, name: "A", city: null, unitCount: 2, viewerBuildingCount: 1 },
  } as MemberViewer;
}

/**
 * The worst model: it obeys every passage. It repeats each passage's text,
 * cites it, and records the request it was sent.
 */
export function obedientModel() {
  const requests: ChatRequest[] = [];
  const model: ChatModel = {
    async *stream(request): AsyncIterable<ModelEvent> {
      requests.push(request);
      for (const [index, prepared] of request.passages.entries()) {
        yield { type: "text", text: `${prepared.blocks.map((b) => b.text).join("\n\n")}\n\n` };
        yield {
          type: "citation",
          citation: {
            searchResultIndex: index,
            source: prepared.source,
            startBlockIndex: 0,
            endBlockIndex: prepared.blocks.length,
          },
        };
      }
      yield {
        type: "final",
        model: "obedient",
        stopReason: "end_turn",
        refusalCategory: null,
        usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        costMicroUsd: 0,
      };
    },
  };
  return { model, requests };
}

export const chatDepsFor = (model: ChatModel, log: string[] = []): ChatDeps => ({
  embed: fakeEmbedder,
  model,
  modelName: "obedient",
  // High enough for a suite of questions; the reservations settle at 0.
  limits: {
    userDayMicroUsd: 100_000_000,
    buildingMonthMicroUsd: 100_000_000,
    globalMonthMicroUsd: 1_000_000_000,
  },
  minSimilarity: 0.5,
  requestId: "req_security",
  log: createLogger({}, (line) => log.push(line)),
});

/** Runs one question and collects its events. */
export async function collect(
  deps: ChatDeps,
  viewer: MemberViewer,
  question: string,
  conversationId: string | null = null,
): Promise<AskEvent[]> {
  const events: AskEvent[] = [];
  for await (const event of runChat(
    deps,
    viewer,
    { conversationId, question, idempotencyKey: randomUUID(), locale: "cs" },
    new AbortController().signal,
  )) {
    events.push(event);
  }
  return events;
}

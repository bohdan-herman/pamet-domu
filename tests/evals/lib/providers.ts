// What the evals run against, chosen by environment variables:
//
//   EVAL_EMBEDDINGS = fake (default) | workers-ai
//     workers-ai calls bge-m3 over the Cloudflare REST API with
//     CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (costs neurons).
//   EVAL_MODEL = stub (default) | replay | live
//     stub:   the CLAUDE_MODE=off model (cites the top three passages); the
//             harness end to end at no cost, scores are not meaningful.
//     replay: recorded answers from tests/evals/recordings/<suite>.json.
//     live:   Claude through AI Gateway (ANTHROPIC_API_KEY, AI_GATEWAY_URL,
//             AI_GATEWAY_TOKEN); PAID — run only with the user's approval
//             and within EVAL_BUDGET_USD. EVAL_RECORD=1 also writes the
//             recording that `replay` plays back.
//
// A recording stores a citation by what it points at (document key, page,
// offset), not by chunk id, so it replays onto a freshly ingested corpus.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { claudeChatModel } from "@/server/ai/chat-model";
import { createClaude } from "@/server/ai/client";
import type { ChatModel, ChatRequest, ModelEvent } from "@/server/chat/model";
import { stubChatModel } from "@/server/chat/stub-model";
import { type Embedder, fakeEmbedder, workersAiEmbedder } from "@/server/retrieval/embed";

const RECORDINGS = resolve(import.meta.dirname, "../recordings");

export function evalEmbedder(): { name: string; embed: Embedder } {
  const mode = process.env.EVAL_EMBEDDINGS ?? "fake";
  if (mode === "fake") return { name: "fake", embed: fakeEmbedder };
  if (mode !== "workers-ai") throw new Error(`EVAL_EMBEDDINGS=${mode}?`);
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token)
    throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required");
  // The Workers AI binding's run(), over REST; the embedder validates the output.
  const ai = {
    async run(model: string, input: unknown): Promise<unknown> {
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      if (!response.ok) throw new Error(`Workers AI ${response.status}`);
      return z.object({ result: z.unknown() }).parse(await response.json()).result;
    },
  } as unknown as Ai;
  return { name: "workers-ai bge-m3", embed: workersAiEmbedder(ai) };
}

/** Where a recorded citation pointed: stable across ingestions. */
const RecordedCitation = z.object({
  document: z.string(),
  page: z.number().int(),
  charStart: z.number().int(),
  startBlockIndex: z.number().int(),
  endBlockIndex: z.number().int(),
});
const RecordedEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("citation"), citation: RecordedCitation }),
  z.object({
    type: z.literal("final"),
    model: z.string(),
    stopReason: z.string().nullable(),
    refusalCategory: z.string().nullable(),
    usage: z.object({
      inputTokens: z.number(),
      outputTokens: z.number(),
      cacheReadTokens: z.number(),
      cacheWriteTokens: z.number(),
    }),
    costMicroUsd: z.number(),
  }),
]);
type RecordedEvent = z.infer<typeof RecordedEvent>;
const Recording = z.record(z.string(), z.array(z.array(RecordedEvent)));
type Recording = z.infer<typeof Recording>;

export interface EvalModel {
  name: string;
  paid: boolean;
  /** The model for one question; `turn` counts the turns of one case. */
  forQuestion(id: string, turn: number): ChatModel;
  /** Writes the recording (live with EVAL_RECORD=1); a no-op otherwise. */
  save(): Promise<void>;
}

const identify = (request: ChatRequest, keyOf: Map<string, string>, index: number) => {
  const prepared = request.passages[index];
  return prepared
    ? {
        document: keyOf.get(prepared.passage.documentId) ?? "?",
        page: prepared.passage.pageFrom,
        charStart: prepared.passage.charStart,
      }
    : null;
};

export async function evalModel(suite: string, keyOf: Map<string, string>): Promise<EvalModel> {
  const mode = process.env.EVAL_MODEL ?? "stub";
  const file = resolve(RECORDINGS, `${suite}.json`);

  if (mode === "stub") {
    return { name: "stub", paid: false, forQuestion: () => stubChatModel, save: async () => {} };
  }

  if (mode === "replay") {
    const recording = Recording.parse(JSON.parse(await readFile(file, "utf8")));
    return {
      name: `replay ${suite}.json`,
      paid: false,
      forQuestion: (id, turn) => replayModel(recording[id]?.[turn] ?? null, keyOf),
      save: async () => {},
    };
  }

  if (mode !== "live") throw new Error(`EVAL_MODEL=${mode}?`);
  const {
    ANTHROPIC_API_KEY: apiKey,
    AI_GATEWAY_URL: gatewayUrl,
    AI_GATEWAY_TOKEN: gatewayToken,
  } = process.env;
  if (!apiKey || !gatewayUrl || !gatewayToken) {
    throw new Error("EVAL_MODEL=live needs ANTHROPIC_API_KEY, AI_GATEWAY_URL and AI_GATEWAY_TOKEN");
  }
  const live = claudeChatModel(createClaude({ apiKey, gatewayUrl, gatewayToken }, 60_000));
  const record = process.env.EVAL_RECORD === "1";
  const recording: Recording = {};
  return {
    name: "live",
    paid: true,
    forQuestion: (id, turn) => ({
      async *stream(request, signal) {
        const events: RecordedEvent[] = [];
        for await (const event of live.stream(request, signal)) {
          if (event.type === "citation") {
            const at = identify(request, keyOf, event.citation.searchResultIndex);
            if (at) {
              events.push({
                type: "citation",
                citation: {
                  ...at,
                  startBlockIndex: event.citation.startBlockIndex,
                  endBlockIndex: event.citation.endBlockIndex,
                },
              });
            }
          } else {
            events.push(event);
          }
          yield event;
        }
        const turns = (recording[id] ??= []);
        turns[turn] = events;
      },
    }),
    save: async () => {
      if (!record) return;
      await mkdir(RECORDINGS, { recursive: true });
      await writeFile(file, `${JSON.stringify(recording, null, 2)}\n`);
    },
  };
}

/**
 * Plays a recorded answer back. A recorded citation is re-pointed at the
 * passage that now holds the same document, page and offset; if retrieval
 * no longer returns that passage, the citation is dropped (as the chat
 * drops any citation outside the retrieved set).
 */
function replayModel(events: RecordedEvent[] | null, keyOf: Map<string, string>): ChatModel {
  return {
    async *stream(request): AsyncIterable<ModelEvent> {
      if (!events) throw new Error("no recording for this question");
      for (const event of events) {
        if (event.type !== "citation") {
          yield event;
          continue;
        }
        const index = request.passages.findIndex((_, i) => {
          const at = identify(request, keyOf, i);
          return (
            at?.document === event.citation.document &&
            at.page === event.citation.page &&
            at.charStart === event.citation.charStart
          );
        });
        const target = request.passages[index];
        if (!target) continue;
        yield {
          type: "citation",
          citation: {
            searchResultIndex: index,
            source: target.source,
            startBlockIndex: event.citation.startBlockIndex,
            endBlockIndex: event.citation.endBlockIndex,
          },
        };
      }
    },
  };
}

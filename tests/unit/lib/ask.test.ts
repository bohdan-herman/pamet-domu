// The Ask vocabulary (M3.3, M3.7): citation markers cannot be forged by the
// model, answers turn into plain text for copying and for the model's
// history, titles are one line, and the meter counts questions.
import { describe, expect, it } from "vitest";
import { AskBoardInput, AskRequest } from "@/features/ask/schemas";
import {
  conversationTitle,
  marker,
  MARKER_PATTERN,
  plainAnswer,
  questionsLeft,
  stripPrivateUse,
} from "@/lib/ask";

describe("citation markers", () => {
  it("wraps the number in private-use characters", () => {
    expect(marker(3)).toBe("3");
    expect([...`a${marker(1)}b${marker(12)}`.matchAll(MARKER_PATTERN)].map((m) => m[1])).toEqual([
      "1",
      "12",
    ]);
  });

  it("removes the model's own private-use characters, so it cannot forge one", () => {
    expect(stripPrivateUse("x9y")).toBe("x9y");
    expect(stripPrivateUse("Čl. 14.3 – ano")).toBe("Čl. 14.3 – ano");
  });

  it("renders markers as [n] for copying, or drops them for the history", () => {
    const content = `Ano.${marker(1)} Jen písemně.${marker(2)}`;
    expect(plainAnswer(content)).toBe("Ano.[1] Jen písemně.[2]");
    expect(plainAnswer(content, false)).toBe("Ano. Jen písemně.");
  });
});

describe("conversationTitle", () => {
  it("is the question on one line", () => {
    expect(conversationTitle("  Můžu si dát\n klimatizaci?  ")).toBe("Můžu si dát klimatizaci?");
  });

  it("is cut to 140 characters with an ellipsis", () => {
    const title = conversationTitle("a".repeat(200));
    expect(title).toHaveLength(140);
    expect(title.endsWith("…")).toBe(true);
  });
});

describe("questionsLeft (the meter)", () => {
  it("divides the allowance by the typical answer's estimate", () => {
    expect(questionsLeft(300_000, 0, 50_000)).toEqual({ left: 6, total: 6 });
    expect(questionsLeft(300_000, 120_000, 50_000)).toEqual({ left: 3, total: 6 });
  });

  it("never goes below zero or above the total", () => {
    expect(questionsLeft(300_000, 400_000, 50_000)).toEqual({ left: 0, total: 6 });
    expect(questionsLeft(300_000, -1, 50_000)).toEqual({ left: 6, total: 6 });
  });
});

describe("POST /api/chat body", () => {
  const valid = {
    buildingId: "4d0f7a7e-2f7a-4a59-9a43-55d8f0f6a8b1",
    text: "  Můžu si dát klimatizaci na balkon?  ",
    idempotencyKey: "0b8b9a63-6d61-4a8c-8f3e-6f5f8f1d2c3b",
    locale: "cs",
  };

  it("trims the question and defaults to a new conversation", () => {
    expect(AskRequest.parse(valid)).toMatchObject({
      text: "Můžu si dát klimatizaci na balkon?",
      conversationId: null,
    });
  });

  it.each([
    { text: "   " },
    { text: "x".repeat(2_001) },
    { buildingId: "1" },
    { idempotencyKey: "retry-1" },
    { locale: "de" },
    { conversationId: "../other" },
  ])("refuses %o", (patch) => {
    expect(AskRequest.safeParse({ ...valid, ...patch }).success).toBe(false);
  });

  it("asks the board only with ids", () => {
    expect(
      AskBoardInput.safeParse({
        buildingId: valid.buildingId,
        questionId: "x",
        idempotencyKey: valid.idempotencyKey,
      }).success,
    ).toBe(false);
  });
});

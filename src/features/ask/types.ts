import type { Citation, LensPassage } from "@/lib/ask";

/** An answer as the Ask screen holds it: stored, or still streaming. */
export interface ClientAnswer {
  id: string | null;
  status: "streaming" | "complete" | "not_found" | "refused" | "failed";
  /** Stored content: Markdown with citation markers. */
  content: string;
  citations: Citation[];
  sources: LensPassage[];
  /** A cited source is no longer visible to the reader (C§22.8). */
  revoked: boolean;
  searchedDocuments: number | null;
  requestId: string | null;
}

export interface ClientTurn {
  key: string;
  questionId: string | null;
  question: string;
  askedAt: string; // ISO
  answer: ClientAnswer | null;
  /** The request this question became ("Odesláno výboru 20:42", 04-screens § 13). */
  sentToBoard: { requestId: string; at: string } | null;
}

export interface AskerScope {
  role: "board" | "owner";
  unitLabels: string[];
}

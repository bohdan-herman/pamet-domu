import type { Citation } from "@/lib/ask";
import type { RequestCategory, RequestStatus } from "@/lib/inbox";

/** A request row as the client holds it (dates as ISO strings). */
export interface ClientRequestRow {
  id: string;
  subject: string;
  category: RequestCategory;
  status: RequestStatus;
  authorName: string;
  authorUnits: string;
  isOwn: boolean;
  lastActivityAt: string;
  snippet: string;
  messageCount: number;
  unread: boolean;
  fromAsk: boolean;
}

export interface ClientThreadMessage {
  id: string;
  authorName: string;
  isBoardReply: boolean;
  isOwn: boolean;
  body: string;
  citations: Citation[];
  aiDrafted: boolean;
  aiEdited: boolean;
  createdAt: string;
}

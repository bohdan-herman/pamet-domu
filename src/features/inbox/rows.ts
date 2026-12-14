import type { RequestRow, ThreadMessage } from "@/server/dal/requests";
import type { ClientRequestRow, ClientThreadMessage } from "./types";

export const toClientRow = (row: RequestRow): ClientRequestRow => ({
  ...row,
  lastActivityAt: row.lastActivityAt.toISOString(),
});

export const toClientMessage = (message: ThreadMessage): ClientThreadMessage => ({
  ...message,
  createdAt: message.createdAt.toISOString(),
});

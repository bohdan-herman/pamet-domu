import { requireBoard } from "@/server/auth/guards";
import { guardRoute } from "@/server/auth/routes";
import { getIngestStatus } from "@/server/dal/documents";
import { sha256Hex } from "@/server/platform/crypto";
import { errorResponse } from "@/server/platform/http";

/**
 * Ingestion progress for the board's stage tracker (architecture § 9.2),
 * polled every 2 s while processing. Owners get 404 (status is board-only).
 * An ETag lets an unchanged answer travel as a bodiless 304.
 */
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/b/[buildingId]/documents/[documentId]/status">,
): Promise<Response> {
  const { buildingId, documentId } = await ctx.params;
  const board = await guardRoute(() => requireBoard(buildingId));
  if (board instanceof Response) return board;
  const status = await getIngestStatus(board, documentId);
  if (!status) return errorResponse("not_found");

  const body = JSON.stringify(status);
  const etag = `"${(await sha256Hex(body)).slice(0, 32)}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { headers: { ...headers, "Content-Type": "application/json" } });
}

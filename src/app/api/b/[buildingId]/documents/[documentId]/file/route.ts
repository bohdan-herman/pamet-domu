import { requireMember } from "@/server/auth/guards";
import { guardRoute } from "@/server/auth/routes";
import { getDocumentFile } from "@/server/dal/documents";
import { getEnv } from "@/server/platform/env";
import { errorResponse } from "@/server/platform/http";
import { createLogger } from "@/server/platform/logger";
import { parseRange } from "@/server/storage/r2";

/**
 * Streams a document's PDF after an RLS check (ADR 0007): the row decides,
 * none → 404 for missing and forbidden alike. Single ranges are served so
 * pdf.js can load pages lazily. `?download=1` asks for an attachment.
 */
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/b/[buildingId]/documents/[documentId]/file">,
): Promise<Response> {
  const { buildingId, documentId } = await ctx.params;
  const viewer = await guardRoute(() => requireMember(buildingId));
  if (viewer instanceof Response) return viewer;
  const file = await getDocumentFile(viewer, documentId);
  if (!file) return errorResponse("not_found");

  const range = parseRange(request.headers.get("range"), file.sizeBytes);
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${file.sizeBytes}`, "Cache-Control": "no-store" },
    });
  }
  const object = await getEnv().DOCS_BUCKET.get(file.fileKey, range ? { range } : undefined);
  if (!object) {
    createLogger().error("documents.file.missing", { documentId });
    return errorResponse("not_found");
  }

  const download = new URL(request.url).searchParams.get("download") === "1";
  const headers = new Headers({
    "Content-Type": "application/pdf",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="document.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Content-Length": String(range ? range.length : file.sizeBytes),
  });
  if (range) {
    const end = range.offset + range.length - 1;
    headers.set("Content-Range", `bytes ${range.offset}-${end}/${file.sizeBytes}`);
  }
  return new Response(object.body, { status: range ? 206 : 200, headers });
}

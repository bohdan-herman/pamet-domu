import { PDF_CONTENT_TYPE, PDF_MAX_BYTES } from "@/lib/pdf-file";
import { requireBoard } from "@/server/auth/guards";
import { guardRoute } from "@/server/auth/routes";
import { getPendingUpload } from "@/server/dal/documents";
import { getEnv } from "@/server/platform/env";
import { errorResponse, rejectCrossSite } from "@/server/platform/http";

/**
 * Upload through the Worker, only where presigning is impossible
 * (R2_UPLOAD_MODE=worker: Miniflare has no S3 endpoint). Same rules as the
 * presigned PUT: the board, one pending document, one content type, the
 * size limit; confirmUpload checks the result as usual.
 */
export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/b/[buildingId]/documents/[documentId]/upload">,
): Promise<Response> {
  const env = getEnv();
  if (env.R2_UPLOAD_MODE !== "worker") return errorResponse("not_found");
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;
  if (request.headers.get("content-type") !== PDF_CONTENT_TYPE) {
    return errorResponse("unsupported_media_type");
  }
  const declared = Number(request.headers.get("content-length") ?? NaN);
  if (!Number.isInteger(declared) || declared <= 0) return errorResponse("invalid");
  if (declared > PDF_MAX_BYTES) return errorResponse("payload_too_large");

  const { buildingId, documentId } = await ctx.params;
  const board = await guardRoute(() => requireBoard(buildingId));
  if (board instanceof Response) return board;
  const pending = await getPendingUpload(board, documentId);
  if (!pending) return errorResponse("not_found");

  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > PDF_MAX_BYTES) return errorResponse("payload_too_large");
  await env.DOCS_BUCKET.put(pending.fileKey, bytes, {
    httpMetadata: { contentType: PDF_CONTENT_TYPE },
  });
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

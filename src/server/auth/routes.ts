import "server-only";
import { errorResponse } from "@/server/platform/http";
import { AccessError } from "./guards";

/**
 * Guards for route handlers: the same guards as pages and actions, with
 * access errors as the API's error shape (401, or 404 for a forbidden or
 * missing building — no existence leak).
 */
export async function guardRoute<T>(guard: () => Promise<T>): Promise<T | Response> {
  try {
    return await guard();
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    return errorResponse(error.code === "unauthenticated" ? "unauthenticated" : "not_found");
  }
}

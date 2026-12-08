import "server-only";
import { withUser, type Viewer } from "@/server/db/rls";
import { readContextSeen, type ContextSeen } from "./context-probe";

/** What Postgres saw as the caller's context (operator check for T4/T12). */
export async function contextSeenBy(viewer: Viewer): Promise<ContextSeen> {
  return withUser(viewer, readContextSeen);
}

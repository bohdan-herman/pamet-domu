import "server-only";
import {
  DEMO_START_PERSONA,
  DEMO_STORY_DATE,
  DEMO_TTL_HOURS,
  type DemoPersonaUsers,
} from "@/lib/demo";
import type { CloneInput, CloneResult, DemoTemplate } from "@/server/dal/demo";
import type { Logger } from "@/server/platform/logger";
import { mapTemplateMembers } from "./personas";

export interface StartDeps {
  maxActiveCopies: number;
  loadTemplate(): Promise<DemoTemplate | null>;
  createUsers(): Promise<DemoPersonaUsers>;
  deleteUsers(userIds: string[]): Promise<void>;
  clone(input: CloneInput): Promise<CloneResult>;
  /** Opens the visitor's session as this persona user. */
  signIn(userId: string): Promise<void>;
  log: Logger;
}

export type StartResult =
  | { ok: true; buildingId: string; recycled: number }
  | { ok: false; code: "unavailable" | "demo_full" };

/**
 * "Try the demo" after Turnstile and the rate limit (M7.2): persona users,
 * the clone, then the visitor's session as Jana (the script's first
 * persona). A failure after the users exist deletes them again, so a
 * failed start leaves no accounts behind; a missing or malformed template
 * answers `unavailable` without creating anything.
 */
export async function startDemo(deps: StartDeps): Promise<StartResult> {
  const template = await deps.loadTemplate();
  const slots = template ? mapTemplateMembers(template.members) : null;
  if (!template || !slots) {
    deps.log.error("demo.template_unusable", { found: template !== null });
    return { ok: false, code: "unavailable" };
  }

  const personas = await deps.createUsers();
  const userOf = new Map(personas.map((persona) => [persona.key, persona.userId]));
  try {
    const map = slots.map((slot) => {
      const to = userOf.get(slot.key);
      if (!to) throw new Error(`no user for persona ${slot.key}`);
      return { from: slot.templateUserId, to };
    });
    const first = userOf.get(DEMO_START_PERSONA);
    if (!first) throw new Error("no user for the start persona");
    const result = await deps.clone({
      templateId: template.templateId,
      map,
      personas,
      ttlHours: DEMO_TTL_HOURS,
      maxActiveCopies: deps.maxActiveCopies,
      storyDate: DEMO_STORY_DATE,
    });
    if (!result.ok) {
      // Every copy is younger than the recycling age: nobody else's copy is
      // taken (security review M2); the users made for this start go again.
      deps.log.info("demo.full");
      await deps.deleteUsers(personas.map((persona) => persona.userId));
      return result;
    }
    await deps.signIn(first);
    deps.log.info("demo.started", { buildingId: result.buildingId, recycled: result.recycled });
    return result;
  } catch (error) {
    await deps
      .deleteUsers(personas.map((persona) => persona.userId))
      .catch((cleanup: unknown) => deps.log.error("demo.cleanup_failed", { error: cleanup }));
    throw error;
  }
}

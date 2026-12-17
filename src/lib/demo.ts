import { z } from "zod";

/**
 * The demo's personas (US-17, C§26), shared by the server (persona users,
 * the clone's member map) and the pages (picker, strip). Each persona is
 * the template member with the same role and unit; names are fictional.
 */
export const DEMO_PERSONAS = [
  { key: "jana", name: "Jana Vlčková", role: "owner", unitLabel: "12" },
  { key: "petr", name: "Petr Šimek", role: "owner", unitLabel: "7" },
  { key: "marek", name: "Marek Hájek", role: "board", unitLabel: null },
] as const;

export type DemoPersona = (typeof DEMO_PERSONAS)[number];
export type DemoPersonaKey = DemoPersona["key"];

export const DemoPersonaKeySchema = z.enum(["jana", "petr", "marek"]);

/** The persona a fresh copy starts as: the brief's script opens on Jana's phone. */
export const DEMO_START_PERSONA: DemoPersonaKey = "jana";

/**
 * The day the template's story is told on (the week after the November 2026
 * gas inspection): a copy moves its deadlines by the days between this date
 * and the visitor's day, so the board home always opens on the same calm
 * mix of upcoming and overdue items (design review M-11).
 */
export const DEMO_STORY_DATE = "2026-11-15";

/** How long a copy lives (ADR 0011). */
export const DEMO_TTL_HOURS = 24;

/** A copy's personas as stored in demo_copies.personas. */
export const DemoPersonasSchema = z
  .array(z.object({ key: DemoPersonaKeySchema, userId: z.uuid() }))
  .min(1)
  .max(8);
export type DemoPersonaUsers = z.infer<typeof DemoPersonasSchema>;

export function demoPersona(key: DemoPersonaKey): DemoPersona {
  // The enum and the list name the same keys, so the lookup always finds one.
  return DEMO_PERSONAS.find((persona) => persona.key === key) ?? DEMO_PERSONAS[0];
}

/** Whole hours until the copy is deleted, rounded up: "smaže se za 23 h"; 0 once expired. */
export function demoHoursLeft(expiresAt: Date, now: Date): number {
  const ms = expiresAt.getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / 3_600_000);
}

/** A copy as its members see it: when it goes, and who its personas are. */
export interface DemoCopyState {
  expiresAt: Date;
  personas: DemoPersonaUsers;
}

/** Which persona the user is in the copy, or null when they are none of them. */
export function personaOf(copy: DemoCopyState, userId: string): DemoPersonaKey | null {
  return copy.personas.find((persona) => persona.userId === userId)?.key ?? null;
}

/** Pages owners cannot open (boardOnPage): a switch to an owner from one of them goes home. */
const BOARD_ONLY = ["/review", "/registers/contracts", "/settings/members", "/settings/invites"];

/** A path segment that names one item (a document, request, conversation). */
const ITEM_SEGMENT = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/.*)?$/;

/**
 * Where a persona switch lands (C§26): the same section when the new
 * persona may see it, otherwise the building's home. A single item (a
 * conversation, a request, a document) may be private to the previous
 * persona, so the switch opens its list instead. Only paths inside the
 * same building are kept (never an outside URL); the picker goes home.
 */
export function personaTarget(from: string, base: string, role: DemoPersona["role"]): string {
  const path = from.split(/[?#]/, 1)[0] ?? "";
  if (path !== base && !path.startsWith(`${base}/`)) return base;
  const rest = path.slice(base.length).replace(ITEM_SEGMENT, "");
  if (rest === "/demo") return base;
  if (role === "owner" && BOARD_ONLY.some((p) => rest === p || rest.startsWith(`${p}/`))) {
    return base;
  }
  return base + rest;
}

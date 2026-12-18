import "server-only";
import { DEMO_PERSONAS, type DemoPersonaKey } from "@/lib/demo";

/** An active member of the demo template (app.demo_template()). */
export interface TemplateMember {
  userId: string;
  role: "board" | "owner";
  unitLabels: string[];
}

export interface PersonaSlot {
  key: DemoPersonaKey;
  templateUserId: string;
}

const matches = (persona: (typeof DEMO_PERSONAS)[number], member: TemplateMember) =>
  persona.role === member.role &&
  (persona.unitLabel === null
    ? member.unitLabels.length === 0
    : member.unitLabels.includes(persona.unitLabel));

/**
 * Pairs every persona with the template member it stands for (same role,
 * same unit), or null when the template does not fit the personas one to
 * one: then the clone could not give every copied member a new user, and
 * the demo answers "unavailable" instead of starting a broken copy.
 */
export function mapTemplateMembers(members: readonly TemplateMember[]): PersonaSlot[] | null {
  if (members.length !== DEMO_PERSONAS.length) return null;
  const slots: PersonaSlot[] = [];
  const used = new Set<string>();
  for (const persona of DEMO_PERSONAS) {
    const found = members.filter((member) => matches(persona, member));
    const member = found[0];
    if (found.length !== 1 || !member || used.has(member.userId)) return null;
    used.add(member.userId);
    slots.push({ key: persona.key, templateUserId: member.userId });
  }
  return slots;
}

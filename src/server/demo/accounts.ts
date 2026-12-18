import "server-only";
import { DEMO_PERSONAS, type DemoPersonaUsers } from "@/lib/demo";
import type { Auth } from "@/server/auth/better-auth";

/** Persona e-mails: reserved TLD (RFC 2606), unique per copy, never deliverable. */
const personaEmail = (key: string, tag: string) => `${key}-${tag}@demo.invalid`;

/**
 * The three persona users of a new copy, created through Better Auth on
 * the auth_svc connection (the profile trigger copies their names). They
 * have no password and no account row: the only way to act as one is the
 * server-only demo sign-in (demo-session.ts). All or nothing: if one
 * insert fails, the others are deleted again.
 */
export async function createPersonaUsers(auth: Auth): Promise<DemoPersonaUsers> {
  const { internalAdapter } = await auth.$context;
  const tag = crypto.randomUUID().slice(0, 8);
  const results = await Promise.allSettled(
    DEMO_PERSONAS.map(async (persona) => {
      const user = await internalAdapter.createUser(
        { name: persona.name, email: personaEmail(persona.key, tag) },
        { method: "demo" },
      );
      return { key: persona.key, userId: user.id };
    }),
  );
  const created = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failed = results.find((r) => r.status === "rejected");
  if (failed) {
    await deletePersonaUsers(
      auth,
      created.map((persona) => persona.userId),
    );
    throw failed.reason;
  }
  return created;
}

/**
 * Deletes persona users with their sessions (and, by cascade, anything
 * they still own). Missing users are skipped, so a purge can be retried.
 */
export async function deletePersonaUsers(auth: Auth, userIds: readonly string[]): Promise<void> {
  const { internalAdapter } = await auth.$context;
  for (const userId of userIds) await internalAdapter.deleteUser(userId);
}

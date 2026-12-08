import "server-only";
import { hmacSha256Hex } from "./crypto";

/**
 * Pseudonymous user id for logs (architecture § 13): lets us correlate one
 * user's requests without logging who they are. Derived from the context key
 * with a label, so it never equals a context signature.
 */
export async function hashUserId(userId: string, key: string): Promise<string> {
  return (await hmacSha256Hex(key, `log-user-hash:${userId}`)).slice(0, 16);
}

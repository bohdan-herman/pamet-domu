/**
 * Invite codes (US-02, threat model TB1): 12 symbols from a 32-letter
 * alphabet without look-alikes (no I, O, 0, 1) = 60 random bits, written as
 * three groups of four, e.g. K7MP-2QXR-9FTA. Only a SHA-256 of the canonical
 * form is stored.
 */
export const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const INVITE_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){2}$/;
const LENGTH = 12;

const group = (symbols: string) => symbols.match(/.{4}/g)?.join("-") ?? symbols;

export function generateInviteCode(
  randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  // 256 is a multiple of 32, so `byte & 31` is unbiased.
  const symbols = Array.from(randomBytes(LENGTH), (byte) => INVITE_ALPHABET[byte & 31]).join("");
  return group(symbols);
}

/** Canonical form of what a person typed or scanned, or null if it cannot be a code. */
export function normalizeInviteCode(input: string): string | null {
  const symbols = input.toUpperCase().replace(/[\s-]/g, "");
  if (symbols.length !== LENGTH) return null;
  const code = group(symbols);
  return INVITE_CODE_PATTERN.test(code) ? code : null;
}

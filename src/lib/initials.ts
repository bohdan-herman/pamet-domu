/**
 * Two-letter initials for the account avatar (C§12): the first letters of
 * the first and last word of the name, else the first letter of the e-mail.
 */
export function initials(name: string, email: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "");
  const picked = words.length > 1 ? [words[0], words.at(-1)] : words;
  const letters = picked.map((word) => (word ? [...word][0] : "")).join("");
  return (letters || [...email.trim()][0] || "?").toLocaleUpperCase("cs");
}

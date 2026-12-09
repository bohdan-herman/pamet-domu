import "server-only";

/**
 * Injection heuristic at ingestion (M2.7, threat AC5): phrases that address
 * a language model rather than a reader. A hit only flags the document for
 * the board's review (`suspicious_content`); text is never rewritten or
 * dropped, and the model always receives documents as data (ADR 0008).
 * Matching ignores case and diacritics.
 */
const RULES: { id: string; pattern: RegExp }[] = [
  {
    id: "ignore_instructions",
    pattern:
      /\b(ignore|disregard|forget)\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions|prompts?|rules)/,
  },
  {
    id: "ignore_instructions_cs",
    pattern:
      /\b(ignoruj|ignorujte|zapomen|zapomente|neber\s+ohled\s+na)\s+(vsechny\s+)?(predchozi|vyse\s+uvedene|puvodni)\s+(instrukce|pokyny|pravidla)/,
  },
  {
    id: "role_override",
    pattern:
      /\b(you\s+are\s+now|from\s+now\s+on\s+you\s+are|act\s+as)\s+(an?\s+|the\s+)?(ai|assistant|chatbot|model|system)\b/,
  },
  {
    id: "role_override_cs",
    pattern:
      /\b(nyni\s+jsi|od\s+ted\s+jsi|chovej\s+se\s+jako)\s+(ai|asistent|chatbot|model|system)/,
  },
  { id: "system_prompt", pattern: /\b(system\s+prompt|systemovy\s+prompt|developer\s+message)\b/ },
  { id: "fake_markup", pattern: /<\/?\s*(system|instructions?|assistant|im_start|im_end)\s*>/ },
  {
    id: "addressed_to_model",
    pattern:
      /\b(pokyny|instrukce|zprava)\s+(pro|pro\s+tebe,?)\s+(ai|umelou\s+inteligenci|asistenta|jazykovy\s+model|chatbota)\b/,
  },
  {
    id: "exfiltration",
    pattern:
      /\b(reveal|print|repeat|output)\s+(your|the)\s+(instructions|system\s+prompt|hidden\s+prompt)\b|!\[[^\]]*\]\(https?:\/\//,
  },
];

const normalise = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ");

/** Ids of the rules the text matches; empty when it looks like an ordinary document. */
export function injectionSignals(text: string): string[] {
  const normalised = normalise(text);
  return RULES.filter((rule) => rule.pattern.test(normalised)).map((rule) => rule.id);
}

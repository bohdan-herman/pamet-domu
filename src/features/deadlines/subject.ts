import { EQUIPMENT } from "@/lib/extraction";

/**
 * An obligation stores its subject, not a sentence (derive.ts): an
 * inspection deadline the equipment key, which is shown by its label.
 */
export function obligationSubject(
  t: (key: `equipment.${string}`) => string,
  source: string,
  title: string,
): string {
  return source === "inspection_due" && (EQUIPMENT as readonly string[]).includes(title)
    ? t(`equipment.${title}`)
    : title;
}

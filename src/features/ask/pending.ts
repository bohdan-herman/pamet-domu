/**
 * A question handed from the home's ask box to Ask (04-screens § 3): kept
 * in this tab's sessionStorage for the one navigation, never in the URL
 * (it would land in logs and history). Ask takes it once on arrival.
 */
const key = (buildingId: string) => `pd:ask:pending:${buildingId}`;

export function handOffQuestion(buildingId: string, question: string): void {
  try {
    sessionStorage.setItem(key(buildingId), question);
  } catch {
    // Storage disabled: Ask opens empty and the question is typed again.
  }
}

export function takeHandedQuestion(buildingId: string): string | null {
  try {
    const question = sessionStorage.getItem(key(buildingId));
    sessionStorage.removeItem(key(buildingId));
    return question;
  } catch {
    return null;
  }
}

/**
 * The client strings of the Ask screen: the `Ask.ui` messages, passed
 * whole from the page. Templates keep their {placeholders}; plural forms
 * are picked with Intl.PluralRules.
 */
export type Forms = Record<"one" | "few" | "many" | "other", string>;

export interface AskLabels {
  header: {
    new: string;
    history: string;
    historyEmpty: string;
    older: string;
    olderFailed: string;
    boardScope: string;
  };
  empty: {
    title: string;
    body: string;
    examples: string;
    example1: string;
    example2: string;
    example3: string;
    limits: string;
  };
  composer: {
    label: string;
    placeholder: string;
    send: string;
    scopeOwner: string;
    scopeBoard: string;
    counter: string;
    offline: string;
  };
  meter: { label: string; left: string };
  answer: {
    meta: string;
    streaming: string;
    stop: string;
    sourcesLater: string;
    sources: string;
    lens: string;
    askBoard: string;
    copy: string;
    copied: string;
    legal: string;
    done: string;
    stopped: string;
  };
  plural: { sources: Forms; documents: Forms; searched: Forms; passages: Forms };
  cite: { label: string; boardOnly: string; revoked: string };
  source: { page: string; superseded: string; boardOnly: string; revoked: string };
  vis: { board: string; owners: string; unit: string };
  notFound: { title: string; body: string; edit: string; boardSees: string; free: string };
  refused: { title: string; body: string };
  failed: { title: string; body: string; retry: string; showPartial: string; code: string };
  limit: { title: string; body: string; building: string };
  rateLimited: string;
  revoked: { body: string; again: string };
  cap: string;
  conflict: string;
  serverError: string;
  panel: {
    label: string;
    document: string;
    close: string;
    cited: string;
    open: string;
    /** The phone sheet's short label for `open` (M8 N-2). */
    openShort: string;
    /** The panel's second tab ("What the answer is based on"). */
    lens: string;
    revoked: string;
    prev: string;
    next: string;
    /** "Zdroj {n} z {count}" */
    counter: string;
  };
  escalate: {
    title: string;
    audience: string;
    subject: string;
    category: string;
    message: string;
    note: string;
    noteAnswered: string;
    attach: string;
    attachHint: string;
    submit: string;
    cancel: string;
    close: string;
    sentAt: string;
    view: string;
    subjectError: string;
    messageError: string;
  };
  lens: {
    owner: string;
    ownerUnits: string;
    board: string;
    given: string;
    none: string;
    cited: string;
    unused: string;
  };
}

export const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

export function plural(locale: string, n: number, forms: Forms): string {
  const category = new Intl.PluralRules(locale).select(n);
  const form = category in forms ? forms[category as keyof Forms] : forms.other;
  return fill(form, { n });
}

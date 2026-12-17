import type { Forms } from "@/features/ask/labels";

/**
 * The client strings of the inbox: the `Inbox` messages, passed whole from
 * the page. Templates keep their {placeholders} (filled with `fill`);
 * client plurals are Intl.PluralRules forms (`plural` of the Ask screen).
 */
export interface InboxLabels {
  title: string;
  tabs: {
    label: string;
    requests: string;
    unread: string;
    announcements: string;
  };
  filters: {
    label: string;
    open: string;
    answered: string;
    closed: string;
    category: string;
    clear: string;
    clearAll: string;
    remove: string;
  };
  status: {
    open: string;
    answered: string;
    closed: string;
  };
  category: {
    question: string;
    repair: string;
    complaint: string;
    other: string;
  };
  row: {
    unread: string;
    unit: string;
    fromAsk: string;
    messages: Forms;
    you: string;
  };
  list: {
    label: string;
    more: string;
    loading: string;
    end: string;
    endOpen: string;
    moreFailed: string;
  };
  empty: {
    boardTitle: string;
    boardBody: string;
    zeroTitle: string;
    zeroAnswered: string;
    ownerTitle: string;
    ownerBody: string;
    noResults: string;
    noResultsStatus: string;
    pick: string;
  };
  new: {
    open: string;
    title: string;
    subject: string;
    category: string;
    body: string;
    audience: string;
    submit: string;
    cancel: string;
    close: string;
    sent: string;
    subjectError: string;
    bodyError: string;
    categoryError: string;
    counter: string;
  };
  thread: {
    back: string;
    statusLabel: string;
    categoryLabel: string;
    updated: string;
    updateFailed: string;
    origin: string;
    originPrivate: string;
    originOwn: string;
    answerLink: string;
    unit: string;
    forBoard: string;
    aiEdited: string;
    aiUnedited: string;
    sources: string;
    older: string;
    more: string;
    less: string;
    privateSource: string;
    privateSourceHint: string;
    citation: string;
    closeRequest: string;
    newSince: string;
  };
  reply: {
    boardTitle: string;
    boardAudience: string;
    ownerTitle: string;
    ownerAudience: string;
    label: string;
    placeholder: string;
    send: string;
    sendSticky: string;
    sending: string;
    statusAfter: string;
    nextAfter: string;
    shortcut: string;
    invalid: string;
    textError: string;
    failed: string;
    retry: string;
    offline: string;
    sentTo: string;
    sentOwner: string;
    closed: string;
  };
  draft: {
    start: string;
    again: string;
    generating: string;
    stop: string;
    header: string;
    edited: string;
    sources: Forms;
    noSources: string;
    sourcesTitle: string;
    removeSource: string;
    page: string;
    boardOnly: string;
    vis: { owners: string; board: string; unit: string };
    hiddenMark: string;
    includeHidden: string;
    generatingHidden: string;
    notFoundHidden: string;
    removed: string;
    undo: string;
    orphan: string;
    warning: string;
    removeSentence: string;
    injection: string;
    legal: string;
    notFound: string;
    refused: string;
    failed: string;
    overBudget: string;
    rateLimited: string;
    confirmTitle: string;
    confirmBody: string;
    confirmSend: string;
    confirmEdit: string;
    replace: string;
  };
  keys: {
    label: string;
    hint: string;
  };
}

export { fill, plural } from "@/features/ask/labels";

# Paměť domu — components and patterns

> Stage: DESIGN · Date: 2026-12-08 · Author: design-director.
> Tokens: [`02-design-system.md`](02-design-system.md). Primitives proposal:
> [`adr-draft-ui-primitives.md`](adr-draft-ui-primitives.md) (Base UI).
> Class lists that already work are in
> [`prototypes/proto.css`](prototypes/proto.css) — lift them, don't retype.
>
> Every component lists: anatomy · variants · sizes · states (default, hover,
> focus-visible, active, disabled, loading, error) · keyboard · accessibility ·
> mobile. "Touch" means `pointer: coarse`. Copy is Czech first, English second.

## Common state rules (apply to every interactive component)

| State | Treatment |
|---|---|
| hover (pointer only) | background one step up (`hover`), 100 ms colour transition; no hover effects on touch |
| focus-visible | 2 px `focus` outline, offset 2 px (inputs inset); never removed |
| active (pressed) | `pressed` background; primary uses `accent-hover`; no scale-down |
| disabled | `ink-faint` text, no hover, `aria-disabled="true"` and kept focusable when the reason must be explained (tooltip says why); never used to pre-block a form [S14] |
| loading | spinner (16 px) replaces the icon, the label stays; control is `aria-busy`; shown only after 300 ms, kept ≥ 500 ms. A pending control keeps its variant's colours — it never takes the disabled look (M1 review, M-3); repeated presses are ignored, not greyed out |
| error | `danger` border + `danger-ink` message under the control with `circle-alert`; message says what to do [S10] |

**Text links** (added in the M0 review, m-3): `accent-ink`, weight unchanged.
Inside running text they are always underlined (`underline decoration-1
underline-offset-2`), because colour alone must not mark them [S25 1.4.1].
Standalone links (footer, "Všechny termíny", system pages) are not underlined
at rest and get the same underline on hover; the hit area stays 44 px on
touch (`min-h-(--tap-min)`). The current page is never a link.

---

## 1. Button

- **Anatomy:** [icon 16] label [trailing icon]. Label is a Czech infinitive verb.
- **Variants:** `primary` (accent; max one per view), `secondary` (subtle bg +
  line border), `ghost` (no bg), `quiet` (ink-muted, for tertiary actions in
  footers), `danger` (destructive confirm only), `icon` (square).
- **Sizes:** default 36 px (pointer) / 44 px (touch); `sm` 32 px / 44 px touch.
  Padding 14/16 px; gap 8 px; text `sm` (pointer) / `base` (touch).
- **States:** common rules. Loading keeps width (no jump).
- **Keyboard:** Enter/Space. Primary in a form is the submit; ⌘↵ submits
  composers.
- **A11y:** `<button type>`; icon-only needs `aria-label` + tooltip; toggle
  buttons use `aria-pressed`.
- **Mobile:** sheet and sticky-bar actions are full width; button rows wrap
  (`flex-wrap`) — never overflow (found in prototype iteration 1: "Zkusit
  znovu" + "Zobrazit nedokončený text" overflowed 375 px). Long labels in
  quiet buttons may wrap to two lines.

## 2. Text field (with validation)

- **Anatomy:** label (sm 500) · optional hint (caption ink-muted) · input
  (raised bg, `line-strong` border, radius control) · message line.
- **Variants:** text, search (leading icon), textarea (auto-grow to 6 lines),
  invite code (tabular, uppercase, letter-spacing 0.08em, groups of 4).
- **Sizes:** 36 px pointer, 44 px touch; text 14/16 px.
- **States:** default; hover border `ink-muted`; focus outline inset; disabled;
  error: `danger` border, message `danger-ink` with icon, `aria-invalid`;
  success is not shown (absence of error is enough).
- **Validation:** on submit first, then live for that field after the first
  error; never on blur of an empty untouched field [S10]. Focus the first
  invalid field on submit. Keep the input.
- **Keyboard:** standard; Esc clears search fields.
- **A11y:** `<label for>`; hint + error linked with `aria-describedby`; error
  text also announced through the polite live region.
- **Mobile:** 16 px text (no iOS zoom), correct `inputmode`/`autocomplete`
  (`email`, `current-password`, `one-time-code` for invite codes).
- **Copy:** "Zadejte e-mail ve tvaru jana@example.cz." / "Kód má 12 znaků,
  např. K7MP-2QXR-9FTA." / "Otázka je moc dlouhá — zkraťte ji pod 2 000 znaků."

## 3. Select and combobox

- **Select** (closed sets ≤ 8: category, request status, visibility after
  upload): trigger looks like a secondary button with chevron; popup is a
  `raised` list, radius container, shadow-overlay, 4 px padding, items 32 px
  (44 touch), check icon on the selected item.
- **Combobox** (open sets: unit picker "Jednotka 12", document picker,
  member search): input + listbox, filters as you type, `aria-activedescendant`
  [S26]. Empty result: "Žádná jednotka neodpovídá „112“."
- **States:** common; loading results shows a 16 px spinner in the input end.
- **Keyboard:** ↓ opens/moves, ↑, Home/End, Enter selects, Esc closes and
  returns focus, typing filters.
- **Mobile:** both open as a bottom sheet (single detent, search field on top,
  list below, "Zavřít"). Native `<select>` is acceptable inside forms on phones.

## 4. Checkbox, radio group, switch

- **Checkbox:** 18 px box, `line-strong` border, radius 4 (control − 2), checked
  fills `accent` with a 2 px check; indeterminate dash. Label to the right;
  whole row is the target (44 px touch).
- **Radio cards** (upload visibility): bordered rows with icon + title + one-
  line explanation; checked row gets `accent` border + `accent-subtle` bg.
  No default selection where the choice has consequences (visibility).
- **Switch:** 36×20 track (`line-strong` off, `accent` on), 16 px thumb; only for
  settings that apply immediately (e.g. "Zobrazovat syntetické dokumenty").
  Never for publish (publishing needs a confirmation — use a button).
- **Keyboard:** Space toggles; arrows move within a radio group.
- **A11y:** native inputs or Base UI with `role="switch"`; group labels via
  `fieldset/legend`.

## 5. Data table (registers, members, contracts)

- **Anatomy:** toolbar (search, filters, density, export later) · sticky header
  row (`surface`, `sm` 500, `ink-muted`) · rows · footer (count + "Načíst
  dalších 50").
- **Density:** comfortable 40 px, compact 32 px; header matches; touch ≥ 44 px
  [S19]. Toggle in the toolbar ("Hustota: Běžná / Kompaktní"), remembered per
  user.
- **Columns:** text left; numbers, money, dates **right-aligned, tabular**; one
  primary column (link) per row; source column last ("s. 3" link). Truncate with
  ellipsis + `title`; no wrapping in compact mode.
- **Sort:** header buttons with three states (none/asc/desc); arrow only on the
  sorted column, unsorted arrow on hover [S19]; `aria-sort` on `th` [S26].
  Server-side, keyset.
- **Selection** (only where a bulk action exists — Review, Deadlines): checkbox
  column, header checkbox with indeterminate; a batch bar replaces the toolbar:
  "3 vybrané · [Označit hotové] [Zrušit výběr]".
- **Row actions:** an `ellipsis` menu at the row end (visible on hover/focus on
  pointer devices, always on touch); primary row action = click on the row.
- **States:** loading = skeleton rows matching column widths; empty (see § 15);
  error = inline banner above the table with "Zkusit znovu"; partial = rows +
  banner "Některé řádky se nepodařilo načíst".
- **Virtualisation:** not in the MVP (≤ 500 rows per view with keyset pages);
  `@tanstack/react-virtual` if a view exceeds 500 rows; keep `aria-rowcount`
  and `aria-rowindex` when virtualised.
- **Keyboard:** Tab to the table, arrows not trapped (it is a table, not a
  grid); j/k move a "current row" outline in Review-like lists only.
- **Mobile:** tables become **lists** (title, two meta lines, key number right);
  sort and filter move into a "Řadit a filtrovat" sheet; horizontal scrolling
  tables are not used for primary content.

## 6. List row (drive, inbox, deadlines, sources)

- **Anatomy:** leading icon or unread dot · title (`sm` 500, up to 2 lines) ·
  meta line (`caption` ink-muted: type · date · pages) · status line (badges +
  visibility mark) · trailing time or action.
- **Variants:** document row, request row (unread dot `accent` + bold subject),
  deadline row (state dot: danger overdue, warning ≤ 7 days, outline otherwise;
  right column relative + absolute date), source row (citation number + title +
  serif quote, 2 lines).
- **States:** hover `hover`; selected (split view) `accent-subtle` + icon in
  `accent-ink`; focus outline; processing (inline 6-segment progress); failed
  (danger icon + reason + action).
- **Edges:** board-only rows carry the hatched edge, unit rows the dotted edge,
  placed in the gutter (`-ml-3 pl-3`) so text stays aligned.
- **A11y:** the row is one link; secondary buttons inside are separate tab
  stops; unread state is text for screen readers ("Nepřečteno").
- **Mobile:** 56 px minimum; the visibility mark moves under the title (found
  in iteration 2: a right-hand mark truncated titles to 18 characters).

## 7. Tabs and segmented filters

- **Tabs** (Inbox: Požadavky | Oznámení; viewer: Dokument | Z čeho odpověď
  vychází): text tabs with a 2 px `accent` underline on the selected tab,
  `ink-muted` others, 40 px (44 touch); counts in `ink-muted` after the label.
  APG tabs keyboard: ←/→ move, Home/End, automatic activation [S26].
- **Filter chips** (status, type, year): secondary small buttons with
  `aria-pressed`; active = `accent-subtle` bg + `accent-line` border + "×" to
  clear. On phones the chip row scrolls horizontally and peeks the next chip.

## 8. Dialog and bottom sheet

- **Dialog (≥ 1024 px):** `raised`, radius container, shadow-modal, max width
  32 rem (forms) / 40 rem (content), 24 px padding, title `title` 600, actions
  bottom-right (secondary left of primary). Scrim `scrim`. Enter: fade + 8 px
  rise, 200 ms `enter`; exit 150 ms `exit`.
- **Bottom sheet (< 1024 px):** same content, anchored bottom, `rounded-sheet`
  top corners, grabber 36×4 px, header with title and a visible **Zavřít**
  (`x`) button [S47], actions in a sticky footer respecting the safe area.
  Detents: *content height* (default) or *medium + large* for the viewer and
  the lens [S13]. Enter 300 ms `enter`; drag follows the finger; release uses
  `--ease-spring`; dismiss past 30 % or a fast flick. One sheet at a time:
  opening a citation from the lens replaces the lens sheet [S13, S47].
- **Keyboard:** focus moves to the first field (or the title for read-only
  sheets); Tab trapped; Esc closes; focus returns to the trigger [S26]. Android
  Back and browser Back close the sheet (history entry).
- **On-screen keyboard:** sheets with inputs lift by
  `--drawer-keyboard-inset`; the focused input scrolls into view above it.
- **Unsaved changes:** swiping down a sheet with edits asks "Zahodit
  rozepsanou odpověď?" [Zahodit] [Pokračovat v psaní].
- **A11y:** `role="dialog"`, `aria-modal`, `aria-labelledby`; alert dialogs
  (destructive) use `alertdialog`.

## 9. Toast

- **Anatomy:** icon · one sentence · optional single action ("Zobrazit",
  "Zpět"). `raised`, radius container, shadow-overlay, max 24 rem.
- **Placement:** bottom-centre above the tab bar on phones; bottom-left on
  desktop (away from the primary action column). Max 3 stacked.
- **Timing:** 5 s; 8 s with an action; hover/focus pauses; never for errors that
  block a task (those are inline) [S28].
- **Motion:** fade + 8 px rise 200 ms; exit fade 150 ms; reduced motion: fade.
- **A11y:** a pre-existing `role="status"` region; never steals focus; the same
  information stays visible on the page (e.g. the new deadline appears in the
  list) [S28]. Type prefix for errors: "Chyba: …".
- **Copy:** "Přidán termín: odstranit závady plynu do 31. 1. 2027.
  [Zobrazit]" · "Dokument zveřejněn pro 48 jednotek." · "Odpověď odeslána –
  Jana Vlčková, jednotka 12." · "Údaj zamítnut. [Zpět]".

## 10. Tooltip and preview card

- **Tooltip:** `ink` bg / `canvas` text (inverted), `caption`, radius control,
  6×8 px padding, max 16 rem. Delay 400 ms first, 0 ms for neighbours within
  300 ms [S23]; no animation beyond a 100 ms fade. Only for icon-only buttons,
  truncated text and absolute dates. Never essential information; never on
  touch (use long-press → popover for dates).
- **Preview card** (citation hover on desktop): `raised`, 22 rem, shows title,
  page, visibility, stamp and the quote in serif (3 lines); opens after 300 ms
  hover or on focus; click opens the viewer.

## 11. Command palette (⌘K / Ctrl K)

- **Anatomy:** dialog 40 rem wide at 12 vh from top; input "Hledat dokumenty,
  usnesení, termíny nebo příkazy…"; grouped results: *Dokumenty*, *Usnesení*,
  *Termíny*, *Požadavky*, *Příkazy* ("Nahrát dokument", "Nová otázka",
  "Přepnout motiv", "Přepnout osobu" in demo); each row: icon, title, meta,
  shortcut hint.
- **Behaviour:** results are permission-filtered by the server (same DAL);
  "Zeptat se: ‹query›" is always the last row — Enter on it opens Ask with the
  text. Recent items when empty.
- **Keyboard:** ⌘K toggles (not animated [S23]); ↑/↓, Enter, Esc; Tab is
  trapped; `aria-activedescendant` listbox [S26].
- **Mobile:** not shown; the top-bar search icon opens a full-screen search with
  the same groups.

## 12. Avatar

- Initials (two letters) on `subtle`, `caption` 600, sizes 24/32 px; no
  generated colours, no photos in the MVP. The board's avatar in a thread uses
  `accent-subtle` + `accent-ink` to mark "za výbor". `aria-hidden` when the name
  is next to it.

## 13. Badge (restricted)

- **Allowed families only:** verification (4 states, 02 § 8.2), document status
  (`Ke kontrole`, `Nezveřejněno`, `Zpracovává se`, `Chyba`), request status
  (`Otevřený`, `Zodpovězený`, `Uzavřený`), deadline state (`Po termínu`), plus
  `Nahrazeno` (superseded) and `Citováno [n]` in the lens.
- **Anatomy:** 20 px tall, `caption` 500, radius control, 6 px padding,
  optional 14 px icon, subtle bg + ink text (no border). Sentence case,
  adjectives, non-interactive [S16, S17].
- Not badges: visibility (a mark), synthetic (a stamp), categories (plain
  text), counts in navigation (plain numbers).

## 14. Visibility mark, stamp, provenance label

Specified in [`02-design-system.md`](02-design-system.md) § 8. Components:
`<VisibilityMark visibility unit? short?>`, `<Stamp kind="synthetic|official|model">`,
`<Provenance kind="ai-draft|ai-extracted|ai-transcribed|ai-edited">`,
`<RowEdge visibility>`. All are `aria-hidden` on the decoration and carry
their text for screen readers ("Viditelné jen pro výbor").

## 15. Empty state

- **Anatomy:** title (`title` 600) stating the status · one or two sentences
  teaching what fills this place · the next action (primary button) · optional
  numbered "start here" list · optional secondary link. Left-aligned, max
  28 rem, no illustration.
- **Kinds:** *first run* (teaches + action), *no results* (names the filter +
  "Zrušit filtry"), *all done* ("To jsou všechny otevřené požadavky." /
  "Všechno je zkontrolované."), *no permission* (explains who can see it, no
  hint of what exists).
- Never "No data" (ban 12) [S46].

## 16. Skeleton

- Mirrors the final layout row by row (same heights, same columns); `subtle`
  blocks radius control; opacity pulse 1.6 s (off under reduced motion); shown
  after 300 ms only; replaced in one step (no per-row fade) [S4].

## 17. Error state

| Level | Pattern | Copy example |
|---|---|---|
| Field | inline under the control | "Vyberte, kdo dokument uvidí." |
| Section (recoverable) | `danger-subtle` banner with icon, what happened, what is safe, one action | "Seznam se nepodařilo načíst. Vaše data jsou v pořádku. [Zkusit znovu]" |
| Page (unrecoverable) | full-page message, link home, request id | "Tuto stránku nelze zobrazit. Odkaz může být neplatný, nebo k ní nemáte přístup. [Zpět na přehled domu] · Kód: req_7f3a2c" |
| Not found / forbidden | identical page for both (no existence leak) | "Dokument nenalezen. Možná byl odstraněn, nebo k němu nemáte přístup." |
| Offline | top strip `surface` + `wifi-off` icon; read views keep cached content, actions queue nothing (MVP: disabled with reason) | "Jste offline. Zobrazujeme naposledy načtený obsah; odesílat můžete po připojení." |
| Rate limited | inline at the action | "Příliš mnoho dotazů za minutu. Zkuste to za 40 s." |

## 18. Stage tracker (ingestion)

- **Anatomy:** six equal segments (4 px bars) with labels: *Nahráno · Čtení
  textu · Rozpoznání · Indexace · Vytěžení · Ke kontrole*; done = `success`
  bar + check; current = `accent` bar + label in `accent-ink`; pending =
  `line`; failed = `danger` bar + `circle-alert` + reason + "Zkusit znovu".
  Elapsed time right ("hotovo za 48 s" / "běží 0:32").
- **Compact form** (list row): 6 mini segments + "Indexace · krok 3 z 6".
- **Phone detail:** collapses to one line once done ("Zpracováno za 48 s").
- **Motion:** stage tick 150 ms (check scale 0.9 → 1 + fade); bars change colour
  instantly. Polling every 2 s; the `status` region announces each stage change
  ("Čtení textu dokončeno") — at most one announcement per 5 s.
- **A11y:** `<ol aria-label="Kroky zpracování">`, current step
  `aria-current="step"`.

## 19. Navigation

- **Desktop sidebar (≥ 1280):** wordmark (serif) · building switcher (name +
  "Brno · 48 jednotek") · search button with ⌘K hint · primary items (Domů,
  Zeptat se, Dokumenty, Ke kontrole [board], Požadavky, Termíny) · section
  "Rejstříky" (Usnesení, Smlouvy [board, lock], Revize) · Nastavení · demo box
  (persona, expiry, "Přepnout osobu"). Items 36 px, icon 20, current item
  `accent-subtle` + `accent-ink`. Counts are plain numbers; overdue shows a red
  dot + "1 po termínu".
- **Rail (768–1279):** 80 px, icon + short label under it (labels are never
  dropped), dot for unread/overdue.
- **Phone top bar:** building name + role (opens switcher), page actions (max
  2 icons), avatar; 52 px; demo strip above (28 px) in demo copies.
- **Account menu** (added in the M1 review): the avatar (initials, § 12) is
  a button in the phone top bar, at the bottom of the rail and in the site
  chrome header when signed in; it opens a menu (pointer) or a sheet (touch)
  with name, e-mail, "Všechny domy" (only with ≥ 2 buildings), "Odhlásit
  se". The sidebar keeps "Všechny domy" and "Odhlásit se" in its footer, both
  with a 20 px icon so their labels share one left edge. Sign-out is never
  only at the bottom of a scrolling page.
- **Labels:** the first item is "Přehled" / "Home" (the building home);
  rail labels fit one line ("Odhlásit" in the rail, "Odhlásit se" elsewhere).
- **Phone tab bar:** 5 items — Domů · Zeptat se · Dokumenty · Požadavky ·
  Více (Ke kontrole, Termíny, Rejstříky, Nastavení). 56 px + safe area,
  icon 24, label `caption`, current item `accent-ink`; count badge on
  Požadavky/Více. Hidden while the on-screen keyboard is open in Ask.
- **A11y:** `<nav aria-label="Hlavní navigace">`, `aria-current="page"`; skip
  link "Přeskočit na obsah".

## 20. Pagination / infinite loading

- Keyset pages of 20 (lists) / 50 (tables) with a **"Načíst dalších 20"**
  button at the end (no infinite scroll: keyboard and screen-reader friendly,
  stable footer). Loading appends skeleton rows; focus moves to the first new
  row. End of list: "To jsou všechny dokumenty." Counts come from the server
  ("52 dokumentů").

## 21. File upload / drop zone

- **Anatomy:** a button-shaped zone "Vybrat PDF nebo ho sem přetáhněte" with
  `upload` icon and limits "PDF do 20 MB a 200 stran" · selected file row (name,
  size `2,4 MB`, pages, "text čitelný"/"sken – použije se přepis AI") · the
  visibility radio cards (no default) · unit combobox when "Jen jedna
  jednotka" · actions.
- **States:** idle; drag-over (2 px dashed `accent` border, `accent-subtle`
  bg, text "Pusťte soubor"); invalid file ("Tohle není PDF. Nahrajte soubor
  ve formátu PDF."); too large ("Soubor má 34 MB; limit je 20 MB."); duplicate
  ("Tento soubor už v domě je: Stanovy SVJ, nahráno 3. 2. 2026. [Otevřít]");
  uploading (determinate progress bar + "1,2 z 2,4 MB", Cancel); failed (§ 17);
  done → closes and the new row appears at the top of the drive with stage 1.
- **Keyboard / a11y:** the zone is a real button (Enter/Space opens the
  picker); drag-and-drop is an enhancement; progress in a `progressbar` with
  `aria-valuetext`; state changes announced [S29].
- **Mobile:** opens as a sheet; the system file picker (Files / camera scan is
  out of scope); upload continues if the sheet closes (row shows progress).

## 22. Ask (AI) components

### 22.1 Composer
- Auto-growing textarea (1–6 lines) in a `raised` container with
  `line-strong` border, radius container, send button (accent, icon `arrow-up`,
  label "Odeslat otázku"). Placeholder "Zeptejte se na pravidla domu…".
- Footer line: scope ("Odpovídá jen z dokumentů, které smíte vidět.") and the
  **allowance meter** (6 segments + "Dnes zbývá 5 z 6 dotazů"; warning colour at
  ≤ 2; at 0 the composer is replaced by the limit message, § 22.8).
- Enter sends on desktop, Shift+Enter new line; on phones Enter = new line and
  the button sends. Max 2 000 characters with a counter after 1 800.
- Sticky at the bottom (above the tab bar on phones; tab bar hides while the
  keyboard is open).

### 22.2 Question
- Right-aligned `subtle` block, max 85 %, `base`; time under it. No avatar.

### 22.3 Answer (streaming → complete)
- **Anatomy:** meta line ("Odpověď z dokumentů domu · 3 zdroje") · **verdict**
  = first paragraph in `lead` 500 (contract with prompt v1: the model writes a
  one-sentence verdict first) · body in `base` (lists allowed) with inline
  citation markers · superseded note (2 px `line-strong` left rule, `sm`
  ink-muted) · **Zdroje** list · actions ("Z čeho odpověď vychází", "Zeptat se
  výboru" for owners, copy) · legal line (`caption`).
- **Streaming:** meta line reads "Odpovídá z dokumentů, které smíte vidět…";
  text appears as it arrives with a static 2 px caret; citation markers appear
  when their citation event arrives; the sources list appears on `done`;
  "Zastavit" (secondary) during streaming. `aria-busy="true"`; screen readers
  get one announcement at the end ("Odpověď je hotová, 3 zdroje") — not every
  delta.
- **Markdown:** restricted renderer (no HTML, no images, links only same-
  origin) — headings are demoted to bold text; tables not rendered.

### 22.4 Citation marker (inline)
- 20 px chip with the number, `accent-subtle`/`accent-ink`, `caption` 600, 4 px
  left margin, 28 px hit area within the line. Board-only source: `subtle` bg,
  lock icon, hatched underline. Revoked source: struck number, `ink-faint`,
  tooltip "Zdroj už není dostupný".
- Click/tap opens the viewer at the passage (desktop: side panel; phone:
  sheet). Hover (desktop): preview card. `aria-label="Zdroj 2: Stanovy SVJ,
  článek 14.3, strana 6"`.

### 22.5 Sources list
- Ordered list; each row: number chip · title + date + article + page · quote
  in serif `sm` (2 lines) · visibility mark (board) · `Nahrazeno …` badge when
  superseded. Rows are buttons opening the viewer. Board-only rows: hatched edge
  + "Jen výbor – vlastníci tento zdroj nevidí".

### 22.6 Viewer (document page with highlighted passage)
- **Desktop side panel (≥ 1280, 520 px):** tabs (Dokument | Z čeho odpověď
  vychází) · header: title, date, pages, stamp, citation number, visibility ·
  quote card (serif `base`, 2 px `highlight-edge` left rule) · page (pdf.js,
  fit width) scrolled so the passage sits in the upper third, passage on
  `highlight-paper`, flash ring fades in 1.2 s · footer: page n of N, prev/next,
  "Otevřít celý dokument".
- **Phone sheet (two detents):** same header, quote in `lead` serif, page
  rendered at 1.5× fit-width centred on the passage (pinch-zoom allowed),
  footer "Zdroj 1 ‹ ›" and "Otevřít celý". "Otevřít celý" switches to a
  full-screen viewer page (not a taller sheet) [S47].
- **States:** loading page (skeleton page + quote already shown from the
  citation — the quote never waits for the PDF); scanned page (no text layer →
  highlight by bounding box from AI transcription, label "Přepsáno AI");
  revoked ("Tento dokument už není dostupný. Odpověď mohla vycházet z jeho
  starší verze."); failed to load ("Stránku se nepodařilo načíst. [Zkusit
  znovu]").
- **Keyboard:** Esc closes; [ and ] previous/next citation; PageUp/PageDown pages.

### 22.7 Permission lens ("Z čeho odpověď vychází")
- **Anatomy:** one sentence naming the evidence set ("Hledali jsme jen
  v dokumentech, které smíte vidět jako vlastnice jednotky 12 – 31 dokumentů.
  Model dostal těchto 6 pasáží a nic jiného.") · ordered list of retrieved
  passages: rank, document · page, `Citováno [n]` badge or "Nepoužito
  v odpovědi", visibility mark, `Nahrazeno` where relevant.
- Board view adds: "Jako člen výboru se ptáte i nad dokumenty jen pro výbor" and
  board-only marks. Never shows counts or titles of passages the asker could not
  see.
- Desktop: second tab of the side panel. Phone: sheet (medium detent).

### 22.8 Answer states
| State | Treatment and copy |
|---|---|
| Not covered (no passage above the floor; no model call) | `surface` box: **"Vaše dokumenty tohle neřeší."** + "V dokumentech, které smíte vidět, jsme k otázce nic nenašli, a proto neodpovídáme odhadem." + [Zeptat se výboru] (primary) [Upravit otázku] + "Výbor uvidí jen tuto otázku, ne celou konverzaci." + "Tento dotaz se nezapočítal do denního limitu." |
| Injection / role-play attempt | identical to *not covered* when retrieval finds nothing; if the model refuses (`stop_reason: refusal`): **"Na tohle Paměť domu neodpoví."** + "Odpovídá jen na otázky o pravidlech a dokumentech domu." + [Zeptat se výboru] — never quotes the attempted instruction back, never says what was filtered |
| Daily allowance used up | warning box replaces the composer: **"Dnešní limit dotazů je vyčerpaný."** + "Obnoví se zítra v 0:00. Mezitím můžete procházet dokumenty nebo poslat dotaz výboru." |
| Building budget used up (board sees why) | owner: same box with "Limit domu na tento měsíc je vyčerpaný. Výbor ho může navýšit v Nastavení." |
| Model failure mid-stream | `danger-subtle` box: **"Odpověď se nepodařilo dokončit."** + "Služba AI teď neodpovídá. Nedokončený text skrýváme, protože ještě neměl ověřené zdroje. Do denního limitu se dotaz nezapočítal." + [Zkusit znovu] [Zobrazit nedokončený text] + request id |
| Rate limited | inline under the composer: "Příliš mnoho dotazů za minutu. Zkuste to za 40 s." (countdown) |
| Citations revoked later | banner on the old answer: "Jeden ze zdrojů už není dostupný. Odpověď může být neaktuální. [Zeptat se znovu]" |
| Conversation cap (12 turns) | "Tato konverzace je dlouhá. Pro přesnější odpověď začněte novou otázku. [Nová otázka]" |

## 23. Review field row (board)

- **Anatomy:** label (`sm` ink-muted, 9.5 rem column on ≥ 640 px) · value (`sm`
  600, tabular for dates/money) · verification badge · quote (serif `sm`) ·
  method note when not exact ("Datum je odvozené ze slov „do konce ledna
  2027“.") · page link · actions [Potvrdit] [Upravit] [Zamítnout].
- **States:** pending (2 px dashed left edge — P5); current (keyboard) row:
  focus outline; edited (value replaced, badge `Upraveno výborem`, original
  shown struck in a tooltip, "Vrátit původní"); confirmed (row collapses to
  value + "Potvrdil Marek Hájek · s. 1", solid `success` left edge); rejected
  (struck, `ink-faint`, "Zamítnuto · Vrátit" for 10 s); suspicious content
  (document-level `danger` banner: "Dokument obsahuje text, který vypadá jako
  pokyn pro AI (s. 4). Zkontrolujte ho před zveřejněním.").
- **Edit:** inline field with the right input (date, money with "Kč" suffix,
  number, text) + [Uložit] [Zrušit]; validation per type.
- **Bulk:** "Potvrdit 4 ověřené" (only `verified_*` states; never
  by-citation/unverified), with undo toast.
- **Keyboard:** J/K next/previous field, C confirm, E edit, X reject, ⇧C confirm
  all verified, Enter opens the page in the viewer; shortcuts listed under the
  list; not animated.
- **Mobile:** stacked (label above value); actions as a wrapping button row;
  sticky footer with the bulk action.

## 24. Drafted reply composer (board)

- **Anatomy:** header "Návrh AI · cituje 3 zdroje · upravte a odešlete" +
  "Nový návrh" · rich-text area with **citation tokens** (atomic inline chips;
  Backspace removes a token and its source) · "Zdroje návrhu" list with remove
  buttons · **board-only warning** when any cited source is board-only
  (warning box: "Návrh cituje dokument jen pro výbor. Jana zdroj 3 neuvidí –
  zobrazí se jí jako „neveřejný zdroj“. Zkontrolujte, že věta neprozrazuje
  neveřejné informace, nebo zdroj odeberte." + [Odebrat zdroj 3 a větu]) ·
  legal line · "Po odeslání: [Zodpovězený ▾]" · [Odeslat].
- **States:** generating (dashed container, text streams in, [Zastavit]);
  ready (dashed — provisional); edited by a human (label changes to "Upraveno
  vámi", edge becomes solid); sending; sent (message shows "Návrh AI upravený
  výborem" in its meta line); failed ("Návrh se nepodařilo vytvořit. Můžete
  odpovědět sami." + [Zkusit znovu]).
- **Send rule (P5, US-14):** an unedited draft opens a confirmation popover
  anchored to the button: **"Odeslat návrh beze změn?"** "Text napsala AI
  a Jana ho uvidí jako odpověď výboru." [Odeslat] [Upravit]. Edited drafts send
  directly. ⌘↵ sends.
- **Mobile:** composer is part of the thread page with a sticky "Odeslat
  odpověď" bar; the owner's message collapses to 4 lines so the draft starts
  above the fold.

## 25. Deadline row and date display

- Dot (state) · title · source line ("Zpráva o kontrole spalinové cesty 2025 ·
  s. 2") · right column: relative (`sm` 600: "za 7 dní", "po termínu 12 dní"
  in `danger-ink`) over absolute (`caption`: "15. 12. 2026") · [Hotovo] (board)
  and a menu (Odložit…, Zamítnout, Přiřadit).
- States: overdue (danger dot + text), due ≤ 7 days (warning dot), due ≤ 30
  days (outline dot), later (no dot), done (struck title, "Hotovo 8. 12.",
  undo 10 s), dismissed (hidden; "Zobrazit skryté").
- Owners see only owner-visible deadlines, without actions.

## 26. Persona switcher (demo only)

- Sidebar demo box / phone account sheet: three rows — **Jana Vlčková** —
  vlastnice jednotky 12 (telefon) · **Petr Šimek** — vlastník jednotky 7 ·
  **Marek Hájek** — předseda výboru; each row says what that person can see
  ("vidí dokumenty pro vlastníky a dopisy pro jednotku 12"). Switching keeps the
  route when allowed, otherwise goes home; toast "Teď jste Marek Hájek (výbor)."
- The demo strip ("Demo · fiktivní dům · smaže se za 23 h") is always visible
  in demo copies.

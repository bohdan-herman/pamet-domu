# Paměť domu — screens

> Stage: DESIGN · Date: 2026-12-08 · Author: design-director.
> Components: [`03-components.md`](03-components.md) (§ numbers referenced as
> C§). Tokens: [`02-design-system.md`](02-design-system.md). Stories: US-01…17
> in [`../01-brief.md`](../01-brief.md).
> Prototypes (served from the repo root on port 4302):
> [`ask.html`](prototypes/ask.html), [`documents.html`](prototypes/documents.html),
> [`inbox.html`](prototypes/inbox.html), [`home.html`](prototypes/home.html);
> screenshots in [`screenshots/`](screenshots/).
>
> Demo data used everywhere: fictional *SVJ Dům U Tří lip, Brno*, 48 units;
> Marek Hájek (předseda výboru), Tomáš Beneš (výbor, pokladník), Jana Vlčková
> (jednotka 12), Petr Šimek (jednotka 7). "Today" = úterý 8. 12. 2026.
>
> Widths: **D** ≥ 1280 (sidebar), **T** 768 (rail), **P** 375 (tab bar).
> State columns use one vocabulary: first-run empty · no results · loading ·
> partial · recoverable error · unrecoverable error · offline · no permission ·
> success.

## Global rules for every screen

- Route-level loading = skeleton of that screen's layout after 300 ms; nothing
  for faster loads [S4].
- Unrecoverable error and no permission share one page: "Tuto stránku nelze
  zobrazit…" (C§17) — forbidden is `not_found`, never "nemáte oprávnění k
  dokumentu X" (no existence leak).
- Offline: the strip from C§17 on top; reads show the last rendered content;
  writes are disabled with the reason in a tooltip/inline line.
- Session expired: a dialog "Byli jste odhlášeni. Přihlaste se znovu – rozepsaný
  text zůstane zachovaný." [Přihlásit se]; unsent composer text is kept in
  `sessionStorage`.
- Every page title follows "‹Screen› – Dům U Tří lip – Paměť domu".

---

## 1. Landing (`/cs`, `/en`)

**Purpose:** explain in 20 seconds what it is and start the demo.
**Primary action:** *Vyzkoušet demo* / *Try the demo*.

**Hierarchy:** 1) what it does in one sentence · 2) Try the demo · 3) a real
screenshot of an answer with a citation · 4) how permissions work (plain prose
+ a small diagram) · 5) from your own Claude / ChatGPT · 6) honesty notes
(synthetic data, not legal advice, privacy) · 7) sign in for real buildings.

```
D ───────────────────────────────────────────────────────────────────────────
 Paměť domu                                         Přihlásit se   [Vyzkoušet demo]
 ──────────────────────────────────────────────────────────────────────────
 Co jsme si v domě odhlasovali                 ┌──────────────────────────┐
 – a kde to stojí.                             │ screenshot: answer +     │
 (fluid hero, left-aligned, max 14 words)      │ chips + highlighted page │
 Výbor nahraje stanovy, zápisy, smlouvy        │ (ask-1440-light.png crop)│
 a revize. Vlastníci se ptají česky a dostanou └──────────────────────────┘
 odpověď s odkazem na konkrétní stránku – jen
 z dokumentů, které smějí vidět.
 [Vyzkoušet demo]  Jak to funguje ↓
 Demo dům je smyšlený. Nic se neregistruje; kopie se smaže za 24 h.
 ──────────────────────────────────────────────────────────────────────────
 Stejná otázka, jiné zdroje        (2 columns: Jana sees 3 sources | Marek sees 4,
                                     one marked "Jen výbor"; text explains RLS
                                     in one paragraph, no jargon)
 Údaje z dokumentů, ověřené citací (review row screenshot + 3 badges explained)
 Z vašeho Claude nebo ChatGPT      (prose + connector screenshot later, M6)
 ──────────────────────────────────────────────────────────────────────────
 Footer: Cituje dokumenty, nejde o právní radu · Soukromí · GitHub · EN/CS
```
- **T:** same, screenshot moves under the text. **P:** hero text (fluid 32 px),
  button full width, then the phone screenshot (ask-375-light.png); the two
  "same question" columns become a swipeable pair with "Jana / Marek" tabs.
- No template landing (ban 3): no feature-card grid, no logo wall, no metrics.

| State | Treatment |
|---|---|
| Demo start loading | Button shows spinner + "Připravujeme vaši kopii domu…" (2–5 s); after 8 s: "Ještě chvilku – kopírujeme 52 dokumentů." |
| Turnstile challenge | inline widget under the button, label "Ověření, že nejste robot (Cloudflare)" |
| Demo capacity full | the oldest copy is recycled automatically; no user-facing state |
| Rate limited | "Z této sítě se dnes spustilo příliš mnoho dem. Zkuste to zítra, nebo se podívejte na video." |
| Error | "Demo se nepodařilo spustit. Zkuste to prosím znovu za minutu. [Zkusit znovu]" |
| Offline | strip; button disabled with reason |

Copy: H1 cs "Co jsme si v domě odhlasovali – a kde to stojí." / en "What our
building decided — and where it's written." Lede en "The board uploads bylaws,
minutes, contracts and inspections. Owners ask in plain language and get an
answer that points to the exact page — only from documents they're allowed to
see."

## 2. Demo start, persona picker, sign-in, sign-up, invite

**Persona picker** (after demo start; US-17). Purpose: choose who to be.
Primary: the first row (Jana) is focused.

```
P / D (centred column 28rem, left-aligned text)
 Kým chcete být?                     Demo · fiktivní dům · smaže se za 24 h
 ┌ Jana Vlčková – vlastnice jednotky 12           → ┐  "Vidí dokumenty pro vlastníky
 │  Doporučeno pro telefon                           │   a dopisy pro jednotku 12."
 ├ Petr Šimek – vlastník jednotky 7               → ┤
 ├ Marek Hájek – předseda výboru                  → ┤  "Vidí vše včetně zápisů výboru."
 └───────────────────────────────────────────────────┘
 Osobu můžete kdykoli přepnout v menu.
```
Rows, not cards (one bordered list). D: same column centred in the canvas with
the wordmark top-left.

**Sign in / sign up:** single column 24 rem; e-mail, password (show/hide),
[Přihlásit se]; links "Vytvořit účet", "Máte pozvánku? Zadat kód". Errors:
"E-mail nebo heslo nesedí." (no hint which); after 3 failures Turnstile
appears: "Pro jistotu ověříme, že nejste robot." Password reset is not in the
MVP: "Zapomenuté heslo? Napište předsedovi výboru – heslo vám zatím
neobnovíme e-mailem."

**Sign-up** also asks for *Jméno a příjmení* (hint "Uvidí ho výbor vašeho
domu."): the members table needs a name (accepted in the M1 review).

**Invite redeem** (`/invite#CODE`, opened from the QR on the noticeboard; the
code lives in the URL fragment, is moved into an HttpOnly cookie and leaves
the address bar — accepted in the M1 review). While a fragment is being
read, show "Načítáme pozvánku…" instead of the empty code form.
Building names usually start with "Dům" or "SVJ", so the name is never put
after "do domu" / "v domě" (M1 review, M-2):

```
Pozvánka                                   (caption, ink-muted)
Dům U Tří lip                              (H1 = the building's own name)
Vlastník jednotky 12 · platí do 7. 1. 2027
```
→ sign up or sign in → home with the status line "Vítejte. Jste vlastníkem
jednotky 12." / "Welcome. You're the owner of unit 12." under the H1 (the H1
already names the building; board: "Jste členem výboru."). Signed in, the
page says which account joins: "Připojíte se jako Jana Vlčková
(jana@example.cz). Nejste to vy? Odhlásit se". Code entry field
(C§2 invite variant). States: expired ("Platnost pozvánky skončila 7. 1. 2027.
Požádejte výbor o novou."), used up ("Pozvánka už byla použita."), wrong
code (generic: "Kód nesedí. Zkontrolujte ho na pozvánce."), rate-limited
(after 10/min: "Příliš mnoho pokusů. Zkuste to za minutu."). A wrong code is
a *field* error: the code field stays, prefilled, with the message under it
and [Pokračovat]; expired / used / revoked are a `danger-subtle` alert (C§17)
with the next step ("Požádejte výbor o novou.") and a secondary [Zadat jiný
kód] button aligned to the text edge.

## 3. Building home (`/b/:id`) — prototype `home.html`

**Purpose:** "What needs me now?" **Primary action:** owners — ask a question;
board — handle the next deadline / review.

**Hierarchy (owner):** 1) next owner-visible deadline (first line, one second
— P4) · 2) ask box with three real example questions · 3) deadlines for owners ·
4) my requests (with replies) · 5) announcements · 6) latest decisions.
**Hierarchy (board):** 1) title + date · 2) ask box · 3) *Do 30 dní* (overdue
first) · 4) to review · 5) unread requests · 6) latest decisions · 7) AI spend
this month.

```
D (board)                                                    P (owner)
┌sidebar┬─────────────────────────────────────────────────┐ ┌─────────────────────┐
│       │ Dům U Tří lip                úterý 8. prosince  │ │Demo strip            │
│       │ Zeptat se [_____________________________] [↑]   │ │Dům U Tří lip ▾    JV │
│       │ [Smím mít psa?] [Noční klid?] [Okna?]           │ ├─────────────────────┤
│       │ Do 30 dní               │ Ke kontrole           │ │┌út┐ Kontrola komínů – │
│       │ ● Revize hromosvodu  po termínu 12 dní [Hotovo]│ ││15│ přístup do bytu  ›│
│       │ ● Kontrola komínů    za 7 dní          [Hotovo]│ │└──┘ út 15. 12. · za 7 │
│       │ ○ Hasicí přístroje   za 12 dní         [Hotovo]│ │Zeptat se [________][↑]│
│       │ ⫽ Výpověď úklid [lock]   za 23 dní         [Hotovo]│ │[chips → scroll]       │
│       │ Poslední rozhodnutí     │ Nepřečtené požadavky 4│ │Termíny pro vlastníky  │
│       │ Usnesení č. 3 … (serif) │ AI tento měsíc 1,84 US$│ │…                      │
└───────┴─────────────────────────┴───────────────────────┘ │Poslední rozhodnutí   │
                                                            └tab bar───────────────┘
```
- **T:** rail; one column in the board order; right-column sections follow the
  deadlines.
- **P (board):** first line = most urgent item (overdue in a `danger-subtle`
  tile "Revize hromosvodu · po termínu 12 dní"), then "Ke kontrole: 1 dokument"
  row, ask box, rest as owner.

| State | Treatment |
|---|---|
| First-run empty (board, new building) | "Dům je založený. Teď nahrajte stanovy a pozvěte vlastníky." two numbered steps with [Nahrát dokument] [Vytvořit pozvánky]. *Until upload exists (M1–M2):* steps 1 Jednotky, 2 Pozvánky, 3 "Nahrajte stanovy a poslední zápis. Tento krok zatím není k dispozici." (muted, no button). A finished step shows a check and its result ("48 jednotek", "3 pozvánky, 1 použitá") and its button becomes a quiet "Upravit"; the primary button sits on the first unfinished step. |
| First-run empty (owner, nothing published) | "Výbor zatím nezveřejnil žádné dokumenty. Až to udělá, zeptáte se tu na pravidla domu." + [Napsat výboru] |
| No deadlines | "Na příštích 30 dní nic nečeká." + link "Všechny termíny" |
| Loading | skeleton: tile, ask box, 4 deadline rows, 2 decision rows |
| Partial | sections load independently; a failed section shows its own inline error with retry |
| Errors / offline / no permission | global rules |
| Success | "Hotovo" on a deadline: row strikes through, toast "Označeno jako hotové. [Zpět]" (10 s) |

Microinteractions: [Hotovo] is optimistic (100 ms strike, row leaves after
10 s or on navigation); suggestion chips fill the ask box and submit (Ask
opens with the question streaming).
Keyboard: `/` focuses the ask box; `g d` documents, `g i` inbox, `g t`
deadlines, `g a` ask (shown in ⌘K).
Edge content: building names up to 80 characters wrap to 2 lines; 0 deadlines;
200 open deadlines ("a dalších 186 – Všechny termíny"); a deadline title of 140
characters clamps to 2 lines.

## 4. Ask (`/b/:id/ask/[conversationId]`) — hero, prototype `ask.html`

**Purpose:** answer a question from the documents the asker may see, with
sources (US-10, US-11, US-12). **Primary action:** send a question; secondary:
open a source; escalate to the board.

**Hierarchy:** 1) the verdict sentence · 2) first citation · 3) conditions/body
· 4) superseded note · 5) sources with quotes · 6) the lens and "Ask the board"
· 7) legal line · 8) composer + allowance.

```
D (board, Marek) – screenshots/ask-1440-light.png
┌sidebar┬──────────────────────────────────────────────┬────────────────────────┐
│       │ Klimatizace na balkoně   (scope)  [Nová otázka]│ Dokument | Z čeho …  ✕│
│       │                       [Můžu si dát klimatizaci?]│ Zápis z mimoř. shrom. │
│       │ Odpověď z dokumentů domu · 4 zdroje             │ SYNTETICKÝ DOKUMENT   │
│       │ Ano, pokud splníte podmínky … (lead)           │ [1] Citováno · s. 3   │
│       │ Usnesení č. 4 … stanoví [1]:                    │ „quote“ (serif base)  │
│       │ • … • … •                                       │ ┌ PDF page ─────────┐ │
│       │ Oznámení … [2].  Výbor eviduje stížnost … [[lock]4] │ │ … ▓▓highlight▓▓ … │ │
│       │ │ Dřívější zákaz … nahradilo [3]                │ └───────────────────┘ │
│       │ Zdroje: 1 … 2 … 3 (Nahrazeno) … ⫽4 Jen výbor   │ s. 3 z 9  ‹ ›  Otevřít│
│       │ [composer……………………………………………………][↑]  18 z 20       │                        │
└───────┴──────────────────────────────────────────────┴────────────────────────┘
```
- **T (768):** rail; one column; citation opens the viewer as a right-side
  sheet (420 px) over the conversation, scrim on the rest.
- **P (375, Jana):** the conversation; composer sticky above the tab bar (tab
  bar hides while typing); citation → viewer sheet (C§22.6, two detents);
  "Z čeho odpověď vychází" → lens sheet; conversation list via the top-bar
  title ("Klimatizace na balkoně ▾" opens a sheet with past conversations and
  "Nová otázka").
- **Conversation list (D):** not a third column — a popover from the header
  title, so the answer keeps its reading width.

| State | Treatment (screenshot) |
|---|---|
| First-run empty | "Zeptejte se na pravidla domu." + "Odpovídáme jen z dokumentů, které smíte vidět, a u každé odpovědi uvidíte, odkud je." + 3 example questions as buttons + "Co Paměť domu neumí: právní rady, výklad sporů, data mimo dokumenty domu." [S33 G1] |
| Streaming | `ask-streaming-375-light.png` — C§22.3 |
| Success | `ask-375-light.png`, `ask-1440-light.png` |
| Viewer open | `ask-viewer-375-light.png` / `-dark.png` |
| Lens open | `ask-lens-375-light.png` |
| Not covered / injection attempt | `ask-notfound-375-light.png` — C§22.8; one tap "Zeptat se výboru" creates the request with the question only and a toast "Dotaz odeslán výboru. Odpověď najdete v Požadavcích." |
| Allowance used up | `ask-limit-375-light.png` |
| Model failure | `ask-failed-375-light.png` |
| Loading conversation | skeleton: question block right, 3 text lines, 2 source rows |
| Partial | answer done but one citation failed to map → marker shows "?" with "Zdroj se nepodařilo dohledat" in the popover; answer keeps the others |
| Unrecoverable / no permission | conversation of another user or deleted → global not-found page |
| Offline | composer disabled: "Jste offline – otázku pošlete po připojení."; existing answers readable; viewer pages not cached show "Stránka není k dispozici offline." |
| Citations revoked | C§22.8 banner on the old answer |

Microinteractions: the question bubble appears instantly (optimistic) [S3];
"Odpovídá z dokumentů…" shows at once; first token target ≤ 3.5 s; markers
appear as citation events arrive; on `done` the sources list appears in one
step (no stagger). Citation tap (P): sheet rises 300 ms `enter`, passage
already in view, ring fades 1.2 s. (D): panel content swaps with a 150 ms
cross-fade if already open; slides in 200 ms from the right if closed. "Kopírovat"
copies the answer as plain text **with** source lines ("[1] Stanovy SVJ, čl.
14.3, s. 6").

Keyboard: Enter send · Shift+Enter newline · Esc stop streaming / close panel
· ⌘↑ edit last question · [ / ] previous/next citation in the viewer ·
`⌘.` toggle the side panel · `n` new question (when composer not focused).

Accessibility: the answer region is `aria-live="off"` while streaming with
`aria-busy`; one polite announcement on done; markers are buttons with full
labels; the lens is reachable by keyboard from every answer.

Edge content: a 2 000-character question (bubble clamps to 6 lines + "Zobrazit
celou otázku"); an answer citing 8 sources (list shows 5 + "Další 3 zdroje");
a source title of 180 characters (clamps to 1 line in chips, 2 in the list);
English question on Czech documents: the answer is in English, quotes stay
Czech with `lang="cs"`; a quote containing a table (rendered as plain text
lines, never as an HTML table).

Copy (en): verdict meta "Answer from your building's documents · 3 sources";
lens "We searched only the documents you may see as the owner of unit 12 — 31
documents. The model received these 6 passages and nothing else."

## 5. Document viewer (`/b/:id/documents/:documentId?page=3&hl=…`)

**Purpose:** read the source in context. **Primary action:** move between
cited passages / pages.

```
D: full page — top bar (← back to answer/drive · title · stamp · visibility ·
   "Stáhnout PDF" (board)) | left: page thumbnails (120 px) | centre: pages at
   fit-width, max 900 px | right (optional, 320 px): "Citace v tomto dokumentu"
   and extracted facts with their pages.
T: thumbnails hidden behind "Stránky" button; facts panel as a sheet.
P: full screen; top bar (← · title 1 line · ⋯); pages fit-width with pinch zoom;
   bottom bar: "s. 3 z 9", ‹ ›, "Citace (2)" sheet.
```
States: loading (page skeleton A4 ratio; text metadata first), scanned page
(banner "Text této stránky přepsala AI – může obsahovat chyby."), revoked /
not found (global), file too slow (> 10 s: progress "Načítáme 6,1 z 18 MB"),
failed ("PDF se nepodařilo zobrazit. [Zkusit znovu] [Stáhnout]"), offline
(cached pages only). Keyboard: ←/→ or PageUp/PageDown pages, `g` go to page,
`+`/`−` zoom, Esc back. Edge: 200-page document (thumbnails virtualised),
landscape pages, a highlight spanning two pages (both highlighted, the jump
goes to the first).

## 6. Documents — drive (`/b/:id/documents`) — hero, prototype `documents.html`

**Purpose:** find any document you may see; for the board: manage what is
uploaded, processed, reviewed and published (US-04–06). **Primary action:**
board — *Nahrát dokument*; owners — open a document.

**Hierarchy (row):** title · type · date · pages · status (processing, to review,
unpublished, failed) · visibility · stamp.

```
D (board) – screenshots/documents-1440-light.png
┌sidebar┬──────────────── list 34rem ─────────┬──────────── detail ─────────────┐
│       │ Dokumenty           [Nahrát dokument]│ Revize plynového zařízení …     │
│       │ [Hledat podle názvu nebo textu…]     │ type · date · pages · uploader  │
│       │ [Typ▾][Rok▾][Viditelnost▾][Ke kontr.×]│ SYNTETICKÝ DOKUMENT            │
│       │ 52 dokumentů · 1 ke kontrole · 1 …   │ Kdo ho uvidí ▾ | Zveřejnění    │
│       │ ⫽ Smlouva o servisu výtahu  ▬▬▬▭▭▭   │ Zpracování ▬▬▬▬▬▬ (6 steps)     │
│       │ ▌Revize plynového zař. Ke kontrole 5 │ Vytěžené údaje  [Potvrdit 4 ov.]│
│       │ ⫽ Zápis ze schůze výboru [lock]          │  field rows (C§23)              │
│       │ ⁞ Dopis vlastníkovi jedn. 12 [door]      │ Po potvrzení vzniknou termíny   │
│       │   Zápis z mimořádného … (2 lines)    │                                 │
│       │ ✕ sken_smlouva… [Přepsat pomocí AI]  │                                 │
│       │   Občanský zákoník ÚŘEDNÍ TEXT       │                                 │
│       │ [Načíst dalších 20]                  │                                 │
└───────┴──────────────────────────────────────┴─────────────────────────────────┘
```
- **T:** list only; a row pushes the detail page. Filters stay visible.
- **P:** list (`documents-375-light.png`); filter chips scroll horizontally;
  search behind the top-bar icon; [Nahrát] in the page header; row → detail
  page (`documents-review-375-light.png`).
- **Owners:** the same list without status, upload, unpublished or board-only
  rows; visibility marks only for unit letters; rows open the viewer directly.

| State | Treatment |
|---|---|
| First-run empty (board) | `documents-empty-375-light.png` — three numbered steps + [Nahrát první dokument] + limits line |
| First-run empty (owner) | "Výbor zatím nezveřejnil žádné dokumenty." |
| No results | "Pro „revize 2019“ s filtrem Jen výbor nic nemáme. [Zrušit filtry]" |
| Loading | `documents-loading-375-light.png` — header and filters stay, rows skeleton |
| Processing | inline 6-segment progress + step name, polled every 2 s |
| Partial | list loads, counts fail → counts line hidden, no error |
| Recoverable error | banner above the list + retry; failed document row with reason + action (C§6) |
| Duplicate upload | see § 7 |
| Unrecoverable / no permission / offline | global rules |
| Success | new upload appears at the top with stage 1; publish toast "Dokument zveřejněn pro 48 jednotek." |

Microinteractions: a new row inserts at the top (200 ms fade, no slide); stage
changes tick (C§18); publish flips "Nezveřejněno" to nothing (the absence is
the published state [S17]).
Keyboard: `u` upload, `/` search, j/k rows, Enter open, `f` filters.
Edge content: 2 000 documents (keyset, "Načíst dalších 20"); a 200-character
title (2 lines, full in detail); a file name with diacritics and spaces
`Zápis ze shromáždění 2021 (oprava).pdf`; 0-page or encrypted PDF ("PDF je
zaheslované. Nahrajte verzi bez hesla.").

## 7. Upload (sheet / dialog) — `documents-upload-375-light.png`, `documents-upload-1440-light.png`

**Purpose:** add a PDF with an explicit audience (US-04). **Primary action:**
*Nahrát a zpracovat*.

Order: file → **Kdo dokument uvidí?** (required, no default, explanation under
each option) → unit picker if "Jen jedna jednotka" → [Nahrát a zpracovat].
Publishing is a separate later step (owners see nothing before it).

| State | Copy / treatment |
|---|---|
| Not chosen visibility on submit | field error "Vyberte, kdo dokument uvidí." focus moves to the group |
| Wrong type | "Tohle není PDF. Nahrajte soubor ve formátu PDF." |
| Too large / too many pages | "Soubor má 34 MB; limit je 20 MB." / "Dokument má 260 stran; limit je 200." |
| Scanned | info line "Dokument je sken – text přepíše AI a označíme ho „Přepsáno AI“." |
| Duplicate | "Tento soubor už v domě je: Stanovy SVJ, nahráno 3. 2. 2026. [Otevřít]" (upload disabled) |
| Uploading | progress bar "1,2 z 2,4 MB" + Cancel; closing the sheet keeps uploading |
| Network failure | "Nahrávání se přerušilo, protože vypadlo připojení. Soubor máte stále v zařízení. [Zkusit znovu]" |
| Rate limited | "Dnes jste nahráli hodně dokumentů najednou. Další nahrajete za 10 minut." |
| Success | sheet closes; toast "Nahráno. Zpracování trvá obvykle do minuty."; row at top |

Keyboard: Enter on the zone opens the picker; arrows within the radio group;
⌘↵ submits.

## 8. Review (`/b/:id/review` and the document detail) — hero

**Purpose:** confirm, edit or reject what Claude extracted before owners rely
on it (US-07). **Primary action:** *Potvrdit ověřené* (bulk) / per-field
*Potvrdit*.

**Hierarchy:** document identity + stamp → visibility and publish → processing
(collapsed when done on phones) → fields grouped by verification (verified
first, then by citation, then unverified) → what confirmation creates (new
deadlines, register rows, supersession proposals) → keyboard hints.

```
/review (queue, D): list of documents with pending counts (left) + the same
detail as § 6 (right). P: queue list → detail page with sticky
[Potvrdit 4 ověřené].
Supersession proposal block (minutes):
  "Usnesení č. 4 (14. 6. 2021) nahrazuje čl. 9.2 domovního řádu 2016?"
  [Ano, nahrazuje] [Ne] — both quotes side by side (serif), D; stacked, P.
```

| State | Treatment |
|---|---|
| Queue empty | "Všechno je zkontrolované." + "Nové údaje se objeví, když nahrajete dokument." |
| Document with 0 fields (e.g. house rules: articles only) | "Z tohoto dokumentu se údaje nevytěžují – slouží jen pro odpovědi. [Zveřejnit…]" |
| Unverified field | danger badge; no bulk confirm; field opens with the page beside it |
| Suspicious content | danger banner at the top (C§23) and publish requires a confirm checkbox "Text jsem zkontroloval(a)" |
| Loading | skeleton of 6 field rows |
| Partial | extraction failed for one family → "Údaje o závadách se nepodařilo vytěžit. [Zkusit znovu] [Doplnit ručně]" |
| Conflict | another board member confirmed meanwhile → row updates with "Potvrdil Tomáš Beneš před 1 min" (no error) |
| Errors / offline / no permission | global; owners hitting `/review` get not-found |
| Success | confirm: row collapses to confirmed (100 ms fade), focus moves to next pending; bulk: toast "Potvrzeno 4 údaje. [Zpět]"; created deadline toast "Přidán termín: odstranit závady plynu do 31. 1. 2027. [Zobrazit]" |

Microinteractions: confirm is optimistic with undo; a failed save reverts the
row and shows "Nepodařilo se uložit – zkuste to znovu." inline.
Keyboard: J/K, C, E, X, ⇧C, Enter = open page in viewer (C§23).
Edge: 200 pending fields (grouped by document, "Načíst další dokument"); a
money value `1 240 000,00 Kč` vs quote `1.240.000,- Kč` (verified_normalized,
badge Ověřeno + method tooltip); a quote of 300 characters (clamps to 3 lines +
"Celý citát").

## 9. Registers (`/registers/resolutions|contracts|inspections`)

### 9.1 Resolutions log (US-08) — board and owners
**Purpose:** "What did we decide about X?" **Primary action:** filter by topic
or search, open the source page.

```
D: header "Usnesení" · search · topic select (Klimatizace a fasáda, Domácí
   zvířata, Krátkodobé pronájmy, Noční klid, …) · year · "Zobrazit nahrazená" toggle
   Grouped by meeting:  Shromáždění 18. 5. 2026 · přítomno 71,3 %
     č. 3  Oprava střešního pláště nad 5. NP …   Přijato  pro 82,1 %   s. 4
           „Shromáždění schvaluje opravu …“ (serif, 2 lines)
   Superseded row: ink-muted, title struck? no — badge "Nahrazeno → usnesení 2021/4"
P: same grouping as a list; votes on a second meta line.
```
Columns (D table mode): č. · Název · Výsledek · Pro (right, %) · Téma ·
Zdroj. States: first-run empty ("Usnesení vzniknou ze zápisů ze shromáždění.
[Nahrát zápis]" board / "Zatím tu nejsou žádná zveřejněná usnesení." owners),
no results, loading (skeleton grouped), partial, errors. Edge: 300
resolutions over 20 years; rejected resolutions (badge-free text "Nepřijato");
a resolution title of 200 characters.

### 9.2 Contracts (board only)
Columns: Dodavatel · Předmět · Cena (right, `4 850 Kč/měs.`) · Začátek · Konec ·
Výpovědní lhůta (`3 měsíce`) · Nejbližší termín výpovědi (right, date; warning
when ≤ 60 days) · Auto-obnova (Ano/Ne) · Zdroj. Default sort: nearest notice
date. P: list rows "ELEVA servis s.r.o. – servis výtahu · 4 850 Kč/měs. ·
výpověď do 30. 9. 2027". Empty: "Smlouvy se objeví, když nahrajete smlouvu
a potvrdíte její údaje." Owners: not-found.

### 9.3 Inspections calendar
D: rows per equipment (Plyn, Výtah, Elektro, Hromosvod, Komíny, Hasicí
přístroje, Hydranty) × a 24-month strip (12 past, 12 future) with dots for
done (outline), due (filled; danger if overdue) and a detail column: poslední
revize · výsledek · závady · příští termín · zdroj. P: list grouped by month
("Prosinec 2026: Komíny 15. 12., Hasicí přístroje 20. 12."). Owners see
inspections from published documents only. Empty: "Revize se objeví z
revizních zpráv. [Nahrát revizní zprávu]".

Keyboard for all registers: `/` search, `t` topic filter, Enter open source.

## 10. Deadlines (`/deadlines`, US-09)

**Purpose:** see and close what is due. **Primary action:** *Hotovo*.
Sections: Po termínu · Do 30 dní · Později · Hotové (collapsed). Rows C§25.
Board extras: assignee avatar, "Přidat termín ručně" (title, date, visibility
board/owners). Bulk select → "Označit hotové". P: same sections, [Hotovo] as a
44 px button on the row's right; long-press opens the menu (also a visible ⋯).
States: empty ("Žádné termíny. Vzniknou z revizí a smluv."), all done ("Na
příštích 30 dní nic nečeká."), loading, partial, errors. Edge: 50 overdue
items (overdue section scrolls; header count "Po termínu · 50").

## 11. Inbox (`/inbox`) — hero, prototype `inbox.html`

**Purpose:** answer owners' requests once, with sources (US-13). **Primary
action (board):** open the next unread request and reply.

**Hierarchy (row):** unread dot · author + unit · time · subject · snippet ·
category · origin ("z otázky v Paměti domu") · message count.

```
D – screenshots/inbox-1440-light.png
┌sidebar┬──── list 28rem ─────────────┬──────────── thread (reading width) ─────┐
│       │ Požadavky   [Nové oznámení]│ Klimatizace na balkoně – stačí oznámení? │
│       │ Požadavky 4 nepř. | Oznámení│                 [Dotaz▾] [● Otevřený▾]   │
│       │ [Otevřené·4][Zodp.][Uzavř.] │ Z otázky v Paměti domu: „…“ (private)    │
│       │ ● Jana Vlčková · jedn. 12   │ JV Jana Vlčková · jednotka 12   20:41    │
│       │   Klimatizace na balkoně…   │    message                               │
│       │ ● Petr Šimek · jedn. 7      │ Odpověď výboru   Uvidí ji jen Jana a výbor│
│       │ ● Ing. Marie Kopecká-…, Ph.D│ ┌ Návrh AI · cituje 3 zdroje [Nový návrh]┐│
│       │ ● Lukáš Navrátil · jedn. 18 │ │ draft with tokens [1] [2] [[lock]3]       ││
│       │ To jsou všechny otevřené…   │ │ Zdroje návrhu ×  · ⚠ board-only note  ││
│       │                             │ │ legal line · Po odeslání ▾ [Odeslat]  ││
└───────┴─────────────────────────────┴──────────────────────────────────────────┘
```
- **T:** list → thread pushed; sticky send bar sits beside the rail.
- **P:** list (`inbox-list-375-light.png`) → thread (`inbox-375-light.png`)
  with the owner's message collapsed to 4 lines, the draft starting above the
  fold, sticky [Odeslat odpověď].
- **Owner view (Jana):** "Moje požadavky" list (own only) with status; thread
  shows the board's reply with citation chips; a board-only source in a reply
  renders as a non-clickable chip "Neveřejný zdroj" (C§24 warning prevents
  this in normal use). Owners create requests with [Nový požadavek]: subject,
  category (Dotaz, Oprava, Stížnost, Jiné), message; "Uvidí ho jen výbor."
- **Announcements tab:** list of announcements (title, date, valid until);
  board: [Nové oznámení] → sheet/dialog (title ≤ 140, body ≤ 4 000, valid
  until), preview, "Zveřejnit pro všech 48 jednotek" confirm; draft from MCP
  (`draft_announcement`) appears here as "Návrh z Claude" (provisional).

| State | Treatment |
|---|---|
| First-run empty (board) | "Zatím žádné požadavky. Vlastníci sem píšou z aplikace nebo z otázky, na kterou dokumenty neodpověděly." |
| Inbox zero (filter Otevřené) | "Žádné otevřené požadavky." + link "Zodpovězené (12)" |
| Empty (owner) | "Zatím jste výboru nepsali. [Nový požadavek]" |
| No results | "Pro kategorii Stížnost nic nemáme. [Zrušit filtr]" |
| Loading | list skeleton (4 rows) + thread skeleton (header, 3 lines, composer) |
| Draft generating | `inbox-generating-375-light.png` |
| Draft failed | "Návrh se nepodařilo vytvořit. Můžete odpovědět sami. [Zkusit znovu]" — empty composer stays usable |
| Over budget (draft) | "Na návrh odpovědi teď nezbývá rozpočet AI. Odpovězte ručně, nebo zkuste zítra." |
| Recoverable error (send) | message stays in the composer, inline "Odpověď se nepodařilo odeslat. [Zkusit znovu]" |
| Partial | thread loads, read-state update fails → silently retried; unread dot stays |
| Unrecoverable / no permission | owner opening someone else's request → not-found |
| Offline | composer disabled with reason; draft text kept locally |
| Success | toast "Odpověď odeslána – Jana Vlčková, jednotka 12."; status → Zodpovězený; next unread request opens on desktop if "Po odeslání otevřít další" is on |

Microinteractions: unread dot clears after 2 s in view (not on hover); status
change is optimistic; the draft streams into the composer (no typing effect
beyond streaming); a board-only token added → warning appears with a 150 ms
fade.
Keyboard: j/k next/previous request · Enter open · `r` reply (focus composer) ·
`d` draft with AI · ⌘↵ send · `e` close request · Esc back to list.
Edge content: a 4 000-character message (collapses to 12 lines on desktop);
40 messages in a thread (older collapsed: "Zobrazit 34 starších zpráv"); 1 000
requests (keyset, filters); a name with title and hyphen "Ing. Marie
Kopecká-Dvořáčková, Ph.D." (truncates in the list, full in the thread).

## 12. Drafted reply (within the thread) — US-14

Specified in C§24. Additional screen rules:
- **Draft is board-retrieval** (it may cite board-only sources); the warning
  and the per-source remove buttons are mandatory, not optional UI.
- **Owner's text is data:** the request text is shown as a quote of the owner,
  never as instructions; if it contains an injection pattern, the draft header
  says "Zpráva obsahuje text, který vypadá jako pokyn pro AI. Návrh ho
  ignoroval." (no quoting).
- **Send confirmation** for unedited drafts (C§24); the sent message carries
  "Návrh AI upravený výborem" in its meta line for transparency to the owner.

## 13. Owner's request from Ask (escalation)

One tap "Zeptat se výboru" opens a sheet prefilled: subject = the question
(editable), category Dotaz, message = the question + "(Odesláno z Paměti domu;
dokumenty na otázku neodpověděly.)", checkbox off by default "Přiložit odkaz
na odpověď Paměti domu" (the link only works for the owner). [Odeslat výboru].
Success: toast + the conversation shows "Odesláno výboru 20:42 · [Zobrazit
požadavek]". Idempotent: double tap does not create two requests.

## 14. Settings — members, units, invites (`/settings/*`, US-01–03)

- **Units:** table (Jednotka, Podlaží, Podíl `25/4 850`, Vlastníci) with bulk
  add ("Vložte řádky: 12; 3; 25/4850") and validation per row ("Řádek 7: podíl
  musí být zlomek, např. 25/4850.").
- **Members:** table (Jméno, Jednotky, Role, Stav, Od); role change menu;
  revoke with confirm "Odebrat Petra Šimka z domu? Ztratí přístup okamžitě, i
  v Claude a ChatGPT." Last board member: action disabled with reason
  "V domě musí zůstat aspoň jeden člen výboru."
- **Invites:** [Vytvořit pozvánku] → unit, role, expiry (1–30 days), uses
  (1–5) → result sheet with QR (black on paper, 200 px), code
  `K7MP-2QXR-9FTA` (tabular, large), link, "Vytisknout na nástěnku" (print
  stylesheet: A5, QR + building + unit + expiry + 3 steps). States: expired,
  used, revoked; list of active invites.
- *M1 review additions:* the page title is "Nastavení" and the sections are
  tabs under it (no H1 that repeats the selected tab); owners, who have one
  section, get no tab bar. The unit picker may stay a native `<select>` until
  the combobox (C§3) exists; role comes first, and for *Vlastník* the empty
  option reads "Vyberte jednotku" and is required. Revoking an invite asks
  "Zrušit pozvánku pro jednotku 40? Kód z nástěnky přestane platit."
  [Zrušit pozvánku] [Ponechat]. Role change and removal confirm with a toast
  (C§9) — "Tomáš Beneš je teď vlastník." / "Bohuslava Přibyslavská-Žďárská
  už nemá přístup." Member status is text, not a badge (C§13): "Aktivní" /
  "Bez přístupu" (never a gendered adjective such as "Odebraný").
- P: tables become lists; invite sheet full height with print hidden. On
  phones the invites list shows per row: unit (title), "Vlastník · platí do
  22. 12. 2026 · použito 0/1" (meta) and the state as text ("Platná",
  "Vypršela 2. 12. 2026"); revoke moves into the row's `ellipsis` menu.

## 15. Connected assistants (`/settings/connections`) and OAuth consent (US-16)

- **Connections list:** client name ("Claude"), building, scopes in words
  ("Číst dokumenty a rejstříky · Vytvářet požadavky"), connected on, last used
  ("před 2 h"), [Odpojit] (confirm: "Odpojit Claude? Přestane mít přístup
  okamžitě."). Empty: "Paměť domu můžete používat i ze svého Claude nebo
  ChatGPT. [Jak připojit]" + the MCP URL `https://…/mcp` in mono with [Kopírovat].
- **Consent screen** (`/oauth/consent`, our page, D and P single column 28 rem):
  "**Claude** chce přístup k Paměti domu" · redirect host shown in mono
  `claude.ai` · building choice (radio; required) · permissions: ☑ "Číst
  dokumenty, usnesení a termíny, které smíte vidět" (required, disabled
  checkbox) · ☐ "Vytvářet požadavky výboru vaším jménem" · note "Claude uvidí
  přesně to, co vidíte vy v aplikaci. Přístup můžete kdykoli odebrat v
  Nastavení." · [Povolit] [Zamítnout]. Unknown client from DCR: warning
  "Tuto aplikaci neznáme. Pokračujte, jen pokud jste ji přidali sami."

## 16. Usage (`/settings/usage`, US-12)

- Owner: today's allowance meter (6 segments) "Dnes zbývá 5 z 6 dotazů · obnoví
  se o půlnoci"; last 30 days as a simple bar list (no chart library).
- Board: building month "1,84 US$ z 5,00 US$" meter + breakdown table (Odpovědi,
  Návrhy odpovědí, Zpracování dokumentů) with counts and US$; per-member usage
  without question text (privacy). Limit editable by board ("Měsíční limit domu",
  number field with US$ suffix, validation 0–50).

## 17. System pages

| Page | Copy (cs) | Action |
|---|---|---|
| Not found / no access | **Tuto stránku nelze zobrazit.** Odkaz může být neplatný, nebo k ní nemáte přístup. | [Zpět na přehled domu] |
| Server error | **Něco se pokazilo u nás, ne u vás.** Zkuste to za chvíli znovu. Kód pro podporu: req_7f3a2c | [Zkusit znovu] |
| Offline (no cache) | **Jste offline.** Paměť domu potřebuje připojení k internetu. | [Zkusit znovu] |
| Demo expired | **Tato demo kopie už vypršela.** Kopie se po 24 hodinách mažou. | [Spustit nové demo] |
| No building | **Zatím nejste v žádném domě.** Založte dům, nebo zadejte kód z pozvánky. | [Založit dům] [Zadat kód]; the header carries the account menu (C§19) so the visitor can see who is signed in and sign out |

Every page in the site chrome (landing, auth, invite, system pages, the
buildings list) has a header action (added in the M1 review): signed out —
"Přihlásit se"; signed in — the account menu (initials, C§12) with name,
e-mail, "Všechny domy" and "Odhlásit se". The wordmark inside the app goes
to `/b` (the buildings list), not to the landing. Sign-out lands on the
sign-in page with the status line "Odhlásili jste se." / "You've signed out."

(The server-error line is the only place we allow "něco se pokazilo", and only
together with "u nás, ne u vás" and a code — ban 12 forbids it as the whole
message.)

## 18. Screenshot index (final iteration)

| Screen | 375 light | 375 dark | 1440 light | 1440 dark | Other |
|---|---|---|---|---|---|
| Ask | `ask-375-light.png` | `ask-375-dark.png` | `ask-1440-light.png` | `ask-1440-dark.png` | `ask-768-light.png`, `ask-{streaming,viewer,lens,notfound,limit,failed}-375-light.png`, `ask-viewer-375-dark.png` |
| Documents + Review | `documents-375-light.png`, `documents-review-375-light.png` | `documents-375-dark.png`, `documents-review-375-dark.png` | `documents-1440-light.png` | `documents-1440-dark.png` | `documents-{upload,empty,loading}-375-light.png`, `documents-upload-1440-light.png` |
| Inbox + drafted reply | `inbox-375-light.png` | `inbox-375-dark.png` | `inbox-1440-light.png` | `inbox-1440-dark.png` | `inbox-768-light.png`, `inbox-{list,generating}-375-light.png` |
| Building home | `home-375-light.png` | `home-375-dark.png` | `home-1440-light.png` | `home-1440-dark.png` | — |
| Type specimen | | | | | `type-specimen.png` |

Re-render: serve the repo root (`python3 -m http.server 4302 --bind
127.0.0.1`), then capture with Playwright at 375×812 (mobile + touch
emulation) and 1440×900, `colorScheme` light/dark; `?as=jana|marek` and
`?state=…` select persona and state.

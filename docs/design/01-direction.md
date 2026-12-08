# Paměť domu — design direction

> Stage: DESIGN · Date: 2026-12-08 · Author: design-director.
> Sources: [`00-research.md`](00-research.md) (IDs in brackets).
> Read with [`../01-brief.md`](../01-brief.md) — personas, stories US-01…US-17
> and the two-minute demo are the brief for every decision here.

## 1. Personality

**Klidná, přesná, sousedská — calm, exact, neighbourly.**
**Not bureaucratic, not cute, not techno-magic.**

| Adjective | What it means on screen | Anti-adjective | What we never do |
|---|---|---|---|
| Calm | Warm paper background, one accent, no badges where a word will do, no motion on page load. A volunteer chair opens it on a Sunday evening and nothing shouts. | Bureaucratic | Form-like grey boxes, ALL-CAPS headers, legalese in the UI, "Dle § … Vám sdělujeme". |
| Exact | Every fact has a page number; dates and money in Czech formats with tabular figures; three named verification states instead of vague "AI confidence". | Cute | Mascots, emoji, jokes in errors, exclamation marks in success messages. |
| Neighbourly | Plain Czech with *vykání*, first names and unit numbers ("Jana, jednotka 12"), "Zeptat se výboru" as a normal next step, not a failure. | Techno-magic | Sparkles, gradients, glow, "✨ AI", "magically", a chat bubble pretending to be a person. |

## 2. Principles (testable in review)

Each principle has a check a reviewer can run on a screenshot or in the app.

1. **Every claim shows its source.** Any sentence the AI wrote and any value it
   extracted is one tap or click from its page with the passage highlighted.
   *Check:* pick any factual sentence in an answer, any extracted field, any
   register row, any deadline — it has a citation chip or a "zdroj" link that
   opens the page at the passage. No source ⇒ the UI says so explicitly
   ("Neověřeno", "Zdroj už není dostupný") [S34, S33-G11].

2. **"Who can see this?" is answered on screen.** Every document reference —
   drive row, citation chip, register row, deadline, request, upload dialog —
   carries a visibility mark (icon + label) whenever it is not the reader's
   default, and the board always sees it. Visibility is never encoded by
   colour alone. *Check:* in any board screenshot, point at a document
   reference and say who can read it; in the upload dialog, visibility has no
   preselected value.

3. **The document speaks in serif; the app speaks in sans.** Verbatim text
   from a document (quotes, cited passages, resolution text, the PDF passage
   preview) is set in Source Serif 4; everything the app or the model writes
   is Public Sans. *Check:* no generated sentence in serif, no quotation in
   sans. This is how a reader tells "what the bylaws say" from "what the AI
   says" without reading a label.

4. **The answer to "what now?" fits one phone screen.** On a 375 × 812
   viewport, the verdict of an answer (first sentence) and its first citation
   chip are visible without scrolling, and the building home shows the next
   deadline as its first line, readable in one second. *Check:* screenshot at
   375 px.

5. **Nothing the AI produced is final until a person says so.** Extracted
   fields, drafted replies and supersession proposals look provisional (a
   dashed edge, the label "Návrh" / "Vytěženo AI") until a board member
   confirms; confirmed items look settled (solid, no label). Owners never see
   an unconfirmed fact [S21, S33-G9]. *Check:* compare a pending and a
   confirmed field in Review; an AI draft cannot be sent with one click.

## 3. Typography

**Two families, both self-hosted through `next/font/google`, subsets
`latin` + `latin-ext`** (Czech needs latin-ext for ě š č ř ž ů ť ď ň) [S43].

| Role | Family | Weights | Why |
|---|---|---|---|
| UI, generated text, numbers | **Public Sans** (variable) [S41] | 400, 500, 600 | Built by the U.S. Web Design System for public-service interfaces: neutral, civic, open (OFL). Generous x-height and open shapes keep 14 px table text and 16 px phone text legible for Marek (52) and Petr (61). True tabular figures (`tnum`, verified: `1111` and `8888` are both 44.81 px at 16 px), so dates, money and deadlines align in columns. |
| Verbatim document text | **Source Serif 4** (variable, optical size) [S42] | 400, 600 | A sturdy text serif whose optical-size axis keeps it readable at 14 px in chips and popovers. It is the typographic signal of principle 3. Default figures are already tabular. |

How the choice was made: seven sans and four serif candidates were set in the
same Czech paragraph with dates, money, a share, a unit label and an invite
code (`docs/design/screenshots/type-specimen.png`).

| Rejected | Reason |
|---|---|
| Inter | The default of countless products (and of untuned shadcn/ui — ban 5). Nothing here needs its tall, tight UI look; Public Sans reads better at 16 px for long Czech text. |
| Geist | Strong identity of another company's developer platform; tone is "dev tool". |
| Atkinson Hyperlegible Next [S40] | Excellent letter differentiation, but its marked zero in dates and money (`2021`, `567,50`) draws the eye in exactly the strings we show most; wide set costs table width. |
| IBM Plex Sans / Serif | Corporate voice of one company; Plex Serif runs wide at phone widths. |
| Source Sans 3 | Small x-height: 14 px table text looks a size smaller than its neighbours. |
| Instrument Sans | Condensed proportions lose legibility at 14 px on phones. |
| Literata, Newsreader | Literata heavy for quotes inside UI; Newsreader's small x-height reads a size smaller than the sans beside it. |

Rules: weights 400 (text), 500 (labels, buttons, nav), 600 (headings, key
numbers); no 700+. Sentence case everywhere. Figures tabular in tables,
dates, money, counts and deadlines. Czech quotation marks „…“ in Czech copy,
“…” in English. The wordmark "Paměť domu" is set in Source Serif 4 600 — the
product's name is "the memory", so it speaks in the documents' voice. No logo
artwork.

## 4. Colour concept — paper, blue ink, marker, stamp

- **Paper.** Neutrals are warm, very low chroma (hue 85, C ≤ 0.012): the
  colour of an archive folder, not a screen grey. This deliberately departs
  from "tint the neutrals toward the brand hue": the accent is ink *on* paper,
  and a warm/cool pairing reads as exactly that; it also keeps us far from
  Tailwind's default slate (ban 5).
- **Blue ink — the one accent** (OKLCH hue 250, L 0.48, C 0.13 light; L 0.72
  dark). Czech originals are signed in blue ink; the accent marks *your* pen:
  the primary action, links, the current selection and focus. Hue 250 is
  bluer and less saturated than Tailwind blue-600 (262) and far from indigo
  (277). Nothing else uses it — not decoration, not charts, not "AI".
- **Marker.** The cited passage in a document is highlighted like a marker on
  paper (`--color-highlight`, yellow hue 98). It is a role, not an accent: it
  appears only on verbatim text.
- **Stamp.** Synthetic and official-text labels are rubber-stamp style
  (`--color-stamp`, a muted red-brown), uppercase and letter-spaced, the only
  uppercase text in the product.
- **Semantic colours are reserved for trust and time:** green = verified,
  amber = verified by citation / due soon, red = unverified / overdue /
  destructive. They share lightness per role so no badge shouts louder than
  another [S8].
- **Visibility is colourless.** Board only = lock + "Jen výbor" + a hatched
  edge; unit only = door + "Jen jednotka 12" + a dotted edge; all owners =
  people + "Všichni vlastníci", no edge. Patterns are second cues; the label is
  the meaning.
- **Dark theme** is a warm graphite (L 0.185, not black), designed value by
  value; the accent becomes a lighter ink (L 0.72) with dark text on it; the
  marker becomes a dim olive so a highlighted passage is still found at night
  without glare.

## 5. Density and motion personality

- **Owners (phone-first): airy.** 16 px text, 56 px list rows, one column, one
  primary action per screen, the composer always in the thumb zone [S3].
- **Board (laptop): medium.** 14 px text, 40 px table rows (Carbon "md")
  [S19], split views (list + detail) from 1024 px, keyboard shortcuts; a
  compact 32 px row density for registers.
- **Motion: quiet and causal.** Motion only explains a cause: where the
  passage is (flash ring on the highlight), which stage just finished (tick),
  where a sheet came from and went. UI feedback ≤ 200 ms, sheets 300 ms,
  Carbon productive curves [S20]; nothing animates on page load; nothing
  triggered from the keyboard animates [S23]; everything has a no-motion
  variant [S24, S11].

## 6. Voice and tone

- **Address:** *vykání* (formal "vy") in Czech; "you" in English. Owners and
  board are adults handling property; informal *tykání* would read as a
  consumer app.
- **Who speaks:** the interface speaks impersonally or as "Paměť domu"; it
  never pretends to be a person ("Jsem tvůj asistent"). The model's answer is
  labelled as an answer from documents, not as a colleague.
- **Plain language** [S18]: sentences under ~20 words in UI copy; the verb
  first on buttons, Czech infinitive (`Nahrát dokument`, `Zeptat se výboru`);
  explain a term the first time (*per rollam*, *usnesení*) or avoid it.
- **Exact:** say *which* document and *who* will see it ("Uvidí ho všech 48
  jednotek"). Numbers, dates and units with non-breaking spaces; non-breaking
  space after one-letter prepositions and conjunctions (v, k, s, z, o, u, a, i)
  [S36–S38].
- **Czech punctuation:** the Czech dash is a spaced en dash (`balkoně – stačí`),
  never an em dash; ranges use an unspaced en dash (`8:00–12:00`, `§§ 1158–1222`);
  quotation marks „…“; ellipsis is one character (…). English copy uses
  “…” and an unspaced em dash. (Found in iteration 2 of the prototypes: em
  dashes in Czech titles looked like double spaces in Public Sans.) The brief's
  watermark text should read `SYNTETICKÝ DOKUMENT – vytvořeno pro demo`.
- **How dashes are set on screen** (found in the M0 review,
  [`reviews/M0.md`](reviews/M0.md) M-1, M-2). Public Sans kerns the en dash
  against an ordinary space (−0.16 em after the dash, −0.11 em before it) but
  not against U+00A0, so `slovo – slovo` renders lopsided and tight. Rendered
  text therefore goes through one `typeset(locale)` step — UI messages and
  the text nodes of model Markdown alike:
  - cs: `slovo␣–␣slovo` → `slovo` U+00A0 `–` U+00A0 `<wbr>` `slovo` (dash
    symmetric, stays at the end of a line [S38], line may still break after
    it); one-letter words get U+00A0 after them.
  - en: `word—word` → `word` U+2060 `—word` (word joiner: the line never
    starts with a dash); straight `'` and `"` become ’ “ ” [S48].
  - Plain-string contexts (`<title>`, `aria-label`, meta) keep U+00A0 but no
    `<wbr>`. Source Serif 4 has no such kerning; verbatim quotes are left as
    the document wrote them.
- **No blame, no drama** [S10]: errors say what happened, what is safe, what
  to do next. No exclamation marks, no "Oops", no "Something went wrong".
- **Legal guardrail**, under every answer and every drafted reply:
  `Cituje dokumenty vašeho domu. Nejde o právní radu.` /
  `Quotes your building's documents. Not legal advice.`

### Example copy

| Kind | Čeština | English |
|---|---|---|
| Button (primary) | Zeptat se | Ask |
| Button (escalation) | Zeptat se výboru | Ask the board |
| Button (board) | Nahrát dokument | Upload document |
| Empty state — drive, first run (board) | **Zatím tu nejsou žádné dokumenty.** Začněte stanovami a posledním zápisem ze shromáždění – z nich Paměť domu odpoví na většinu dotazů vlastníků. [Nahrát první dokument] | **No documents yet.** Start with the bylaws and the latest assembly minutes — they answer most owners' questions. [Upload the first document] |
| Empty state — Ask not covered | **Vaše dokumenty tohle neřeší.** V dokumentech, které smíte vidět, jsme k otázce nic nenašli, a proto neodpovídáme odhadem. [Zeptat se výboru] – Výbor uvidí jen tuto otázku, ne celou konverzaci. | **Your documents don't cover this.** We found nothing about it in the documents you may see, so we won't guess. [Ask the board] — The board sees only this question, not the whole conversation. |
| Error — upload | Nahrávání se přerušilo, protože vypadlo připojení. Soubor máte stále v zařízení. [Zkusit znovu] | The upload stopped because the connection dropped. The file is still on your device. [Try again] |
| Error — answer failed | Odpověď se nepodařilo dokončit: služba AI teď neodpovídá. Do denního limitu se nezapočítala. [Zkusit znovu] | The answer couldn't be finished: the AI service isn't responding. It didn't count towards your daily limit. [Try again] |
| Confirmation — publish | **Zveřejnit pro všechny vlastníky?** „Zápis ze shromáždění 2026“ uvidí všech 48 jednotek a Paměť domu z něj začne odpovídat. [Zveřejnit] [Zatím ne] | **Publish to all owners?** All 48 units will see "Assembly minutes 2026", and Paměť domu will start answering from it. [Publish] [Not yet] |
| Confirmation — send AI draft unchanged | **Odeslat návrh beze změn?** Text napsala AI a Jana ho uvidí jako odpověď výboru. [Odeslat] [Upravit] | **Send the draft unchanged?** The AI wrote this text and Jana will see it as the board's reply. [Send] [Edit] |
| Success toast | Odpověď odeslána – Jana Vlčková, jednotka 12. | Reply sent — Jana Vlčková, unit 12. |
| Success toast (review) | Přidán termín: odstranit závady plynu do 31. 1. 2027. [Zobrazit] | Deadline added: fix the gas defects by 31 Jan 2027. [View] |

### Glossary (cs → en, used consistently)

| Čeština | English | Note |
|---|---|---|
| SVJ (společenství vlastníků jednotek) | owners' association | spell out once on the landing page |
| výbor / člen výboru | the board / board member | role `board` |
| vlastník, vlastnice | owner | role `owner` |
| jednotka 12 | unit 12 | never "byt" in the UI (units can be non-residential) |
| shromáždění | (owners') assembly | |
| usnesení č. 4 | resolution no. 4 | |
| stanovy · domovní řád | bylaws · house rules | |
| revize · kontrola · závada | inspection · check · defect | |
| termín · po termínu | deadline · overdue | |
| požadavek · oznámení | request · announcement | |
| zveřejnit · nezveřejněno | publish · unpublished | |
| Jen výbor · Všichni vlastníci · Jen jednotka 12 | Board only · All owners · Unit 12 only | visibility labels |
| Ověřeno · Ověřeno citací · Neověřeno · Upraveno výborem | Verified · Verified by citation · Unverified · Edited by the board | verification labels |
| Ke kontrole | To review | document status + nav item |
| Návrh AI · Vytěženo AI | AI draft · Extracted by AI | provenance labels |
| Z čeho odpověď vychází | What this answer is built from | the permission lens |
| SYNTETICKÝ DOKUMENT – vytvořeno pro demo | SYNTHETIC DOCUMENT — made for the demo | stamp; Czech text stays Czech in both locales because it is printed on the PDF |
| Úřední text · staženo 8. 12. 2026 | Official text · retrieved 8 Dec 2026 | legal texts |

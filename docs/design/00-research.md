# Paměť domu — design research

> Stage: DESIGN · Date: 2026-12-08 · Author: design-director.
> Every link below was opened on 2026-12-08 and returned HTTP 200 (dead links
> were replaced; see "Replaced links"). Later documents cite these IDs
> (`[S6]`, `[P2]`) next to the decisions they support.

How to read an entry: **what we take** is the principle; **where** is the
place in this design system that applies it. Sources were chosen by the rule
"primary or practitioner, never listicle": platform guidelines, design-system
documentation, research organisations, practitioners on their own sites,
standards bodies and the Czech language institute.

## 1. Fundamentals

**[S1] Building Your Color Palette** — Adam Wathan & Steve Schoger, *Refactoring UI*.
<https://www.refactoringui.com/previews/building-your-color-palette>
- What we take: define every shade up front instead of `lighten()`/`darken()`
  on the fly; 8–10 greys do most of the work; semantic colours are used
  sparingly and get their own shades.
- Where: `tokens.css` has a closed set of colour roles and resets Tailwind's
  palette (`--color-*: initial`); hover states are their own tokens
  (`accent-hover`), not computed.

**[S2] Line length** — Matthew Butterick, *Butterick's Practical Typography*.
<https://practicaltypography.com/line-length.html>
- What we take: 45–90 characters per line, measured in characters rather than
  pixels.
- Where: `--container-reading: 42.5rem` (≈ 68 characters of Public Sans at
  16 px) for answers, quotes, request threads and the landing page body.

**[S3] Doherty Threshold** and **Fitts's Law** — Jon Yablonski, *Laws of UX*.
<https://lawsofux.com/doherty-threshold/> · <https://lawsofux.com/fittss-law/>
- What we take: respond within ~400 ms or show progress; targets that are
  used often should be large and close to where the hand already is.
- Where: optimistic confirm/reject in Review, the pending user bubble in Ask
  appears instantly, ingestion shows named stages; the phone composer and the
  tab bar sit in the thumb zone; primary actions in sheets are full width.

**[S4] Skeleton Screens 101** — Samhita Tankala, Nielsen Norman Group, 2023.
<https://www.nngroup.com/articles/skeleton-screens/>
- What we take: skeletons only for full-page loads of 1–10 s, matching the
  final layout; no "frame-only" skeletons; spinners for a single module;
  progress indicators for anything over 10 s.
- Where: every screen's loading state in `04-screens.md` mirrors its final
  layout; ingestion (30–90 s) uses a stage tracker, never a skeleton; nothing
  shows a loader before 300 ms.

**[S5] Designing with fluid type scales** — James Gilyead & Trys Mudford, *Utopia*, 2020.
<https://utopia.fyi/blog/designing-with-fluid-type-scales/>
- What we take: interpolate a type scale between two viewport anchors with
  `clamp()`.
- Where: only the landing page (`text-hero`, `text-intro` in `tokens.css`);
  the app uses fixed sizes so tables and forms do not reflow as the window
  resizes.

**[S9] Modular scale** — Heydon Pickering & Andy Bell, *Every Layout*.
<https://every-layout.dev/rudiments/modular-scale/>
- What we take: one ratio applied strictly creates harmony; components accept
  scale steps, not arbitrary lengths.
- Where: type scale ratio 1.125 from 14 px; no arbitrary `text-[15px]`.

**[S10] Error-Message Guidelines** — Tim Neusesser & Evan Sunwall, Nielsen Norman Group, 2023.
<https://www.nngroup.com/articles/error-message-guidelines/>
- What we take: show the error next to its cause; say what happened and how
  to fix it in plain words; keep the user's input; never blame; match
  prominence to severity.
- Where: the error patterns in `03-components.md` § Error state and every
  error copy line in `04-screens.md`.

**[S46] Designing Empty States in Complex Applications** — Kate Kaplan, Nielsen Norman Group, 2021.
<https://www.nngroup.com/articles/empty-state-interface-design/>
- What we take: an empty state reports status, teaches the feature and offers
  a direct next action; never "No records" while still loading.
- Where: first-run and no-results states on every screen; the Ask empty state
  teaches with three real questions.

## 2. Colour

**[S6] OKLCH in CSS: why we moved from RGB and HSL** — Andrey Sitnik & Travis Turner, Evil Martians.
<https://evilmartians.com/chronicles/oklch-in-css-why-quit-rgb-hsl>
- What we take: OKLCH lightness is perceptual, so a fixed L gives predictable
  contrast across hues; keep colours inside the sRGB gamut or provide a P3
  variant deliberately; tokens as custom properties, themes by redefining them.
- Where: all colour tokens are OKLCH and inside sRGB (checked by
  `docs/design/tools/check-contrast.mjs`); light/dark via `light-dark()`.

**[S7] Radix Colors — Understanding the scale** — WorkOS / Radix.
<https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale>
- What we take: a 12-step role logic — app and subtle backgrounds, element
  normal/hover/pressed, three border strengths, solid and solid-hover, low-
  and high-contrast text.
- Where: neutral roles `canvas → surface → subtle → hover → pressed → line →
  line-strong → ink-muted → ink`.

**[S8] Designing accessible color systems** — Daryl Koopersmith & Wilson Miner, Stripe, 2019.
<https://stripe.com/blog/accessible-color-systems>
- What we take: give every hue the same lightness curve so any badge or text
  colour has the same contrast regardless of hue; check pairs systematically.
- Where: success/warning/danger `-subtle` share L 0.955 and `-ink` share
  L 0.44–0.48, so the three verification badges read with equal weight.

**[S15] Primer — Color usage** — GitHub.
<https://primer.style/product/getting-started/foundations/color-usage/>
- What we take: separate functional roles (fg/bg/border) from semantic roles
  (accent, success, attention, danger); the border step used for interactive
  controls is the minimum-contrast step.
- Where: `line` (decorative) vs `line-strong` (control boundary, ≥ 3:1).

## 3. Platforms and design systems

**[S11] Human Interface Guidelines — Accessibility** — Apple.
<https://developer.apple.com/design/human-interface-guidelines/accessibility>
- What we take: default control size 44×44 pt on iOS (minimum 28×28 pt);
  check contrast in both appearances; under Reduce Motion replace x/y/z
  transitions with fades.
- Where: `--tap-min: 2.75rem`; all phone targets ≥ 44 px; reduced-motion
  variants are cross-fades.

**[S12] Make apps more accessible** — Android Developers (Material).
<https://developer.android.com/guide/topics/ui/accessibility/apps>
- What we take: touch targets of at least 48×48 dp.
- Where: tab bar items and sheet actions are 48 px tall on phones (the larger
  of the two platform rules wins where it is cheap).

**[S13] Human Interface Guidelines — Sheets** — Apple.
<https://developer.apple.com/design/human-interface-guidelines/sheets>
- What we take: sheets for short, self-contained tasks; medium and large
  detents; a grabber for resizable sheets; swipe to dismiss plus an explicit
  Cancel/Done pair; never stack sheets.
- Where: the PDF viewer and permission lens are two-detent sheets on phones;
  upload, filters and the draft reply composer are single-detent; one sheet at
  a time (opening a citation from the lens replaces the lens sheet).

**[S14] Web Interface Guidelines** — Vercel.
<https://vercel.com/design/guidelines>
- What we take: `:focus-visible` rings never obscured; keyboard-complete
  flows; 24 px minimum hit area, 44 px on mobile; ≥ 16 px inputs on iOS;
  delay loaders 150–300 ms and keep them ≥ 300–500 ms; keep labels on loading
  buttons; animate transform/opacity, never `transition: all`; tabular
  numbers; curly quotes; non-breaking spaces; `color-scheme` and
  `theme-color` in dark mode.
- Where: the motion, focus and loading rules in `02-design-system.md`; the
  copy rules in `01-direction.md` § 6.

**[S16] Lozenge — usage** — Atlassian Design System.
<https://atlassian.design/components/lozenge/usage>
- What we take: status labels are for states that change what people do;
  non-interactive; sentence case; never colour alone.
- Where: the Badge component is restricted to four families (verification,
  document status, request status, deadline state); visibility is a *mark*,
  not a badge.

**[S17] Tag** — GOV.UK Design System.
<https://design-system.service.gov.uk/components/tag/>
- What we take: use the fewest statuses that work; the absence of a tag can
  be a state; tags are adjectives and never links or buttons.
- Where: "Zveřejněno" is the unmarked default in the drive — only
  "Nezveřejněno" gets a badge; the owners-visibility mark is omitted in
  owner views where it would be on every row.

**[S18] Writing guidelines — clear language** — GOV.UK content and publishing guidance.
<https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/writing-guidelines/clear-language/>
- What we take: sentences under ~25 words; active voice; talk to the reader;
  plain words; explain a specialist term the first time.
- Where: voice and tone (`01-direction.md` § 6); every empty state and error.

**[S19] Data table — usage** — IBM Carbon Design System.
<https://carbondesignsystem.com/components/data-table/usage/>
- What we take: row heights 24/32/40/48/64 px with the header matching the
  rows; three sort states with the arrow only on the sorted column; a batch
  action bar replaces the toolbar when rows are selected; skeletons for slow
  tables.
- Where: register tables use 40 px (comfortable) and 32 px (compact) rows;
  Review's "Potvrdit ověřené" batch bar.

**[S20] Motion** — IBM Carbon Design System.
<https://carbondesignsystem.com/elements/motion/overview/>
- What we take: productive motion for task work (70–240 ms), expressive only
  for rare significant moments; standard / entrance / exit curves.
- Where: `--ease-standard`, `--ease-enter`, `--ease-exit` are Carbon's
  productive curves; durations 100/150/200/300 ms.

**[S21] Carbon for AI** — IBM Carbon Design System.
<https://carbondesignsystem.com/guidelines/carbon-for-ai/>
- What we take: mark AI-generated content consistently wherever it appears,
  give an explanation on demand, and let people revert an edited AI
  suggestion. We deliberately **reject** its light/glow/gradient styling (our
  hard ban 1); our AI marker is typographic.
- Where: the "Návrh AI" label on drafted replies, "Vytěženo AI" on extracted
  fields, the "Z čeho odpověď vychází" (permission lens) explanation, and
  "Obnovit návrh" (revert) in the reply composer.

## 4. Interaction and motion

**[S22] Invisible Details of Interaction Design** — Rauno Freiberg, 2023.
<https://rauno.me/craft/interaction-design>
- What we take: interruptible motion; spatial consistency (things come from
  where they live); frequent actions need little or no animation; lightweight
  actions may fire mid-gesture, destructive ones only on release.
- Where: the citation viewer slides from the chip's side (desktop) or from the
  bottom (phone); sheet drags are interruptible; j/k navigation in Review and
  Inbox is not animated.

**[S23] You Don't Need Animations** — Emil Kowalski.
<https://emilkowal.ski/ui/you-dont-need-animations>
- What we take: every animation needs a purpose; frequency decides intensity;
  keyboard-initiated actions are never animated; UI motion stays under 300 ms;
  adjacent tooltips open without delay once one is open.
- Where: motion rules in `02-design-system.md` § 7; tooltip timing.

**[S24] Accessible Animations in React with "prefers-reduced-motion"** — Josh W. Comeau.
<https://www.joshwcomeau.com/react/prefers-reduced-motion/>
- What we take: no-motion-first — write static styles and add motion inside
  `prefers-reduced-motion: no-preference`; default to reduced motion on the
  server render.
- Where: components use Tailwind's `motion-safe:` variants only; the
  `tokens.css` reduce-motion block is a backstop.

## 5. Accessibility

**[S25] WCAG 2.2** — W3C. Quick reference, contrast definition and Understanding documents.
<https://www.w3.org/WAI/WCAG22/quickref/> ·
<https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio> ·
<https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html> ·
<https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html> ·
<https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html>
- What we take: 4.5:1 text, 3:1 large text and UI boundaries (1.4.3,
  1.4.11); targets ≥ 24×24 CSS px or spaced (2.5.8); focus not hidden by
  sticky bars (2.4.11); status messages announced without focus (4.1.3);
  reflow at 320 px (1.4.10).
- Where: the contrast script implements the WCAG formula; sticky headers use
  `scroll-padding-top`; streaming answers and upload progress announce through
  polite live regions.

**[S26] WAI-ARIA Authoring Practices — Combobox, Dialog (modal), Tabs, Table** — W3C.
<https://www.w3.org/WAI/ARIA/apg/patterns/combobox/> ·
<https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/> ·
<https://www.w3.org/WAI/ARIA/apg/patterns/tabs/> ·
<https://www.w3.org/WAI/ARIA/apg/patterns/table/>
- What we take: keyboard contracts and roles for each pattern
  (`aria-activedescendant` combobox, focus trap and return in dialogs, arrow
  keys between tabs, `aria-sort` on sortable headers).
- Where: keyboard sections of `03-components.md`.

**[S28] Notifications** — Heydon Pickering, *Inclusive Components*.
<https://inclusive-components.design/notifications/>
- What we take: use a pre-existing `role="status"` live region; never move
  focus to an FYI message; a toast may only repeat information that stays
  visible elsewhere; prefix types with text ("Chyba:").
- Where: Toast component; every toast in `04-screens.md` has a persistent
  counterpart on the screen.

**[S29] DropZone** — Adobe, React Aria.
<https://react-aria.adobe.com/DropZone>
- What we take: a drop target must have a keyboard and screen-reader
  equivalent (a file button), announce drop-target state, and show a visible
  drop state.
- Where: the Upload drop zone is a labelled button first, a drop target second.

## 6. AI and trust

**[S32] Explainability + Trust** — Google PAIR, *People + AI Guidebook*.
<https://pair.withgoogle.com/chapter/explainability-trust/>
- What we take: calibrate trust, don't maximise it; show which data the
  answer used and whose data it is; say when missing data limits the answer;
  prefer categorical confidence to percentages.
- Where: three categorical verification states instead of a confidence score;
  "Your documents don't cover this" instead of a guess; the permission lens
  names the evidence set ("only documents you may see as the owner of
  unit 12").

**[S33] Guidelines for Human-AI Interaction** — Saleema Amershi et al., Microsoft Research, CHI 2019.
<https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/>
- What we take: G1/G2 make clear what the system can do and how well; G9
  support efficient correction; G10 scope services when in doubt; G11 make
  clear why the system did what it did; G16 convey consequences of actions.
- Where: Ask empty state lists what it answers from (G1); verification badges
  (G2); confirm/edit/reject in one keystroke (G9); not-found instead of a model
  call (G10); citations and the lens (G11); publish and send confirmations
  name who will see what (G16).

**[S34] Citations** — Emily Campbell, *Shape of AI*.
<https://www.shapeof.ai/patterns/citations>
- What we take: deep-link to the exact passage; support a quick check (hover
  preview) and a deep check (open the source); say plainly when a source is
  missing; keep citation metadata short and consistent.
- Where: citation chip → popover with the quote (desktop) → viewer with the
  highlighted passage; the "Zdroj už není dostupný" state.

**[S35] Citations** — Anthropic, Claude Platform Docs.
<https://platform.claude.com/docs/en/build-with-claude/citations>
- What we take: each citation carries the exact `cited_text` and a location
  in the provided content, so the UI can show the verbatim quote and map it
  to a page without trusting the model's paraphrase.
- Where: chips always show the quote from `cited_text` in the serif, never
  the model's wording.

## 7. Czech language and locale

**[S36] Kalendářní datum** — Ústav pro jazyk český AV ČR, *Internetová jazyková příručka*.
<https://prirucka.ujc.cas.cz/?id=810>
- What we take: `8. 12. 2026` with spaces after the dots and no leading
  zeros; spelled-out months for running text (`14. června 2021`); en dash for
  ranges (`16.–17. června`, `1. ledna – 31. prosince 2026`).
- Where: date formats in `02-design-system.md` § 9.

**[S37] Značky, čísla a číslice** — ÚJČ AV ČR.
<https://prirucka.ujc.cas.cz/?id=785>
- What we take: thousands separated by spaces, decimal comma, a space between
  number and unit (`20 MB`, `14 %`, `§ 1206`).
- Where: number and money formats; `1 234 567,50 Kč`.

**[S38] Zalomení řádků** — ÚJČ AV ČR.
<https://prirucka.ujc.cas.cz/?id=880>
- What we take: one-letter prepositions and conjunctions (k, s, v, z, o, u,
  a, i), numbers and units, day and month, titles and names must not be split
  across lines.
- Where: the copy rule "non-breaking space after one-letter words" and the
  `formatDate`/`formatMoney` helpers emit U+00A0.
- Also (added in the M0 review): a spaced dash stays at the end of the line,
  never at the start of the next one; an unspaced range dash should not be
  split at all. Hence the no-break space *before* the Czech dash and the
  `typeset()` rule in `01-direction.md` § 6.

**[S48] Straight and curly quotes** — Matthew Butterick, *Butterick's Practical Typography*.
<https://practicaltypography.com/straight-and-curly-quotes.html>
- What we take: always curly quotes and apostrophes (’ “ ”); straight marks
  only for feet and inches.
- Where: English copy (`it’s`, `can’t`, “…”); `typeset()` checks in tests.

## 8. Type and tooling

**[S40] Atkinson Hyperlegible Next** — Braille Institute, 2025.
<https://www.brailleinstitute.org/freefont/> — considered; see `01-direction.md` § 3.

**[S41] Public Sans** — U.S. Web Design System.
<https://github.com/uswds/public-sans> · <https://fonts.google.com/specimen/Public+Sans>
- What we take: a neutral, open (OFL) grotesque built for public-service
  interfaces, variable 100–900, latin-ext, true tabular figures (`tnum`).
- Where: the UI family.

**[S42] Source Serif 4** — Frank Grießhammer, Adobe (Google Fonts).
<https://fonts.google.com/specimen/Source+Serif+4>
- What we take: a sturdy text serif with an optical-size axis that stays
  readable at 14 px on phones; latin-ext.
- Where: the verbatim-document family.

**[S43] Font optimization** — Next.js documentation.
<https://nextjs.org/docs/app/getting-started/fonts>
- What we take: `next/font/google` self-hosts at build time (no request to
  Google at runtime), with subsets and a CSS variable.
- Where: `subsets: ["latin", "latin-ext"]`, `variable: "--font-public-sans"` /
  `"--font-source-serif"`.

**[S44] Theme variables** — Tailwind CSS documentation.
<https://tailwindcss.com/docs/theme>
- What we take: `@theme` namespaces generate utilities; `--color-*: initial`
  removes the default palette.
- Where: `src/styles/tokens.css`.

**[S45] Lucide — guide** — Lucide contributors.
<https://lucide.dev/guide/>
- What we take: one consistent 24 px outline set (ISC licence), tree-shakable
  React package, adjustable stroke.
- Where: the only icon library; stroke 1.75; sizes 16/20/24.

**[S30] Drawer** — Base UI (MUI). <https://base-ui.com/react/components/drawer>
and **[S31] vaul** — Emil Kowalski. <https://github.com/emilkowalski/vaul>
- What we take: Base UI's Drawer (v1.x) gives swipe-to-dismiss, snap points
  and an on-screen-keyboard inset variable; vaul's README marks it
  unmaintained.
- Where: the proposal in `adr-draft-ui-primitives.md`.

**[S49] How to Favicon in 2026: Three files that fit most needs** — Andrey Sitnik, Evil Martians.
<https://evilmartians.com/chronicles/how-to-favicon-in-2021-six-files-that-fit-most-needs>
- What we take: `favicon.ico` 32 px for legacy requests, one `icon.svg`,
  `apple-touch-icon` 180 px, manifest icons 192 and 512 px and a maskable
  512 px with the mark inside the central 409 px.
- Where: the app-icon set in `02-design-system.md` § 11.1.

**[S50] Adaptive icon support in PWAs with maskable icons** — Thomas Steiner & Tiger Oakes, web.dev.
<https://web.dev/articles/maskable-icon>
- What we take: the safe zone is a centred circle with a radius of 40 % of
  the icon width; everything outside may be cropped by the launcher.
- Where: `icon-maskable.svg` keeps the "P" inside that circle.

**[S51] favicon, icon, and apple-icon** — Next.js documentation.
<https://nextjs.org/docs/app/api-reference/file-conventions/metadata/app-icons>
- What we take: `app/favicon.ico` (root segment only), `app/icon.svg` and
  `app/apple-icon.png` generate the `<link>` tags; no manual metadata.
- Where: the implementation note for the engineer in `reviews/M0.md` (M-4).

**[S47] Bottom Sheets: Definition and UX Guidelines** — Page Laubheimer, Nielsen Norman Group, 2023.
<https://www.nngroup.com/articles/bottom-sheet/>
- What we take: always show a visible Close; support Back; don't stack
  sheets; avoid sheets for long reading.
- Where: every sheet has "Zavřít" in its header; the full PDF viewer on a
  phone becomes a full-screen view (not a tall sheet) after "Otevřít celý
  dokument".

## 9. Product references

Learn the reasoning, never copy layout, branding or assets.

| ID | Product | What to learn | What to avoid |
|---|---|---|---|
| **P1** | **Linear** — "How we redesigned the Linear UI (part Ⅱ)", Karri Saarinen et al., 2024. <https://linear.app/now/how-we-redesigned-the-linear-ui> | Perceptual colour space generating themes from few inputs; the accent used *less* for a calmer UI; alignment of icons and labels as felt quality; keyboard-first triage and a command palette | The dark, developer-tool look and Inter Display; density tuned for engineers, not for a 61-year-old owner on a phone |
| **P2** | **NotebookLM / Gemini Notebook** — "Use chat", Google Help. <https://support.google.com/notebooklm/answer/16179559?hl=en> | Citations are verbatim quotes; hover shows the quote, click scrolls the source to it; the user chooses which sources answer — the closest public analogue to our permission lens | Bare numbered markers that say nothing until hovered; generative extras (audio overviews) that dilute "answers from your sources" |
| **P3** | **Perplexity** — "How does Perplexity work?", Help Center. <https://www.perplexity.ai/help-center/en/articles/10352895-how-does-perplexity-work> | Numbered inline citations as a contract: every claim has a source; sources visible before you scroll | Web-source clutter (favicons, cards); answer length that pushes the verdict below the fold on phones |
| **P4** | **Elicit** — "How we evaluated Elicit Systematic Review" and Help Center. <https://elicit.com/blog/how-we-evaluated-elicit-systematic-review> · <https://support.elicit.com/en/articles/14758168-extracting-data-from-a-table-within-a-paper-in-column-answers> | Extraction tables where each value shows its supporting quote; flagged high-confidence answers; honesty about table-extraction limits | Trusting model quotes without checking them — independent tests found quotes often don't match, which is why our verifier checks quotes in code and the badge reflects that check |
| **P5** | **Things 3** — "Scheduling To-Dos in Things", Cultured Code. <https://culturedcode.com/things/support/articles/2803579/> | A deadline is distinct from "when to start"; a calm Deadlines list in date order; colour reserved for what is actually late | Gesture-only shortcuts; a personal-task mental model (our deadlines belong to the building and come from documents) |
| **P6** | **Front** — "Get real-time conversational assistance with Copilot" and shared drafts. <https://help.front.com/en/articles/4848832> · <https://help.front.com/en/articles/2216> | AI drafts land *in the composer* as editable text, not as sent messages; drafts are visible to the team before sending | Autopilot/auto-reply; drafts whose sources are not shown — ours always show citations and need a human send |
| **P7** | **Stripe Dashboard** — "Web Dashboard", Stripe Docs. <https://docs.stripe.com/dashboard/basics> | Filterable tables with status, money formatted per locale, `?` for shortcuts, quiet sidebar | Analytics-first home pages; a 48-unit building needs a to-do list, not charts |
| **P8** | **GOV.UK Design System** — Tag component and content guidance. <https://design-system.service.gov.uk/components/tag/> | Plain-language, civic trust; restraint with statuses; content written for people under stress | Its visual identity (strong yellow focus, crown typography) — we borrow the reasoning, not the look |

### Mood only (not rules)

- Paper archives and official gazettes: black text on warm paper, blue
  signatures, rubber stamps, a marker pen on a printed page. These give the
  metaphor for `canvas`, `accent`, `stamp` and `highlight`.

## 10. Replaced links

| Tried | Result | Replaced with |
|---|---|---|
| `support.elicit.com/en/articles/597825` | 404 | Elicit blog + table-extraction help article (P4) |
| `help.front.com/en/articles/914304` | 404 | Copilot article 4848832 and shared drafts 2216 (P6) |
| `www.perplexity.ai/hub/faq` | 404 | Help Center article 10352895 (P3) |
| `react-spectrum.adobe.com/react-aria/DropZone.html` | 301 | `react-aria.adobe.com/DropZone` (S29) |
| `guidance.publishing.service.gov.uk/.../use-clear-language/` | 404 | `.../writing-guidelines/clear-language/` (S18) |
| `designsystem.gov.cz/pravidla/` | 403 to automated fetch | not cited |

## 11. Evidence produced here

- `docs/design/prototypes/type-specimen.html` and
  `docs/design/screenshots/type-specimen.png`: seven sans and four serif
  candidates set in the same Czech text (diacritics, dates, money, unit labels,
  invite code). Basis for the type choice in `01-direction.md` § 3.
- `docs/design/tools/check-contrast.mjs`: the contrast and gamut check that
  produces the table in `02-design-system.md` § 2.4.

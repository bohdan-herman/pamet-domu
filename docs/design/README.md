# Paměť domu — design

> Stage: DESIGN · Date: 2026-12-08 · Owner: design-director
> (`docs/design/**`, `src/styles/tokens.css`).

**Direction in three lines**

1. **Calm, exact, neighbourly** — not bureaucratic, not cute, not techno-magic.
2. **Public Sans** for the app's voice, **Source Serif 4** for the documents'
   voice: every verbatim quote is serif, everything generated is sans.
3. **Warm paper, one blue-ink accent, a marker for cited passages, a stamp for
   synthetic documents**; visibility (board / owners / unit) is colourless:
   icon + label + hatch/dots.

## Files

| File | What |
|---|---|
| [`00-research.md`](00-research.md) | 40+ cited sources (`[S1]…`) and 8 product references (`[P1]…`), all links checked 2026-12-08 |
| [`01-direction.md`](01-direction.md) | personality, five testable principles, type choice, colour concept, density, motion, voice with cs/en copy, glossary |
| [`02-design-system.md`](02-design-system.md) | colour roles, **contrast table (script-verified)**, type scale, space, radius, elevation, motion, visibility/trust marks, cs-CZ formats, exceptions, icons, a11y baseline |
| [`../../src/styles/tokens.css`](../../src/styles/tokens.css) | Tailwind 4 `@theme` tokens, light + dark via `light-dark()` |
| [`03-components.md`](03-components.md) | 26 components with states, keyboard, a11y, mobile — incl. the AI set (composer, streaming answer, citations, viewer, permission lens, answer states, review row, drafted reply) |
| [`04-screens.md`](04-screens.md) | 17 screen specs: hierarchy, D/T/P layouts, every state, microinteractions, shortcuts, copy, edge content; screenshot index |
| [`adr-draft-ui-primitives.md`](adr-draft-ui-primitives.md) | proposal for the engineer: Base UI primitives, no table library in the MVP |
| [`prototypes/`](prototypes/) | `ask.html`, `documents.html`, `inbox.html`, `home.html` (+ `type-specimen.html`); `_load.js` inlines the real `tokens.css` into the Tailwind 4 browser build; `proto.css` is the component class layer |
| [`screenshots/`](screenshots/) | 34 PNGs: every hero screen at 375 and 1440, light and dark (2× for the README), plus states, review and 768 (1× to keep the repository small) |
| [`tools/check-contrast.mjs`](tools/check-contrast.mjs) | zero-dependency WCAG contrast + gamut check of `tokens.css` (`--strict` for CI) |
| [`assets/app-icon/`](assets/app-icon/) | app icon: serif "P" in blue ink on paper — `icon.svg`, `favicon.ico`, `apple-icon.png`, manifest PNGs; rebuilt by [`tools/build-app-icon.mjs`](tools/build-app-icon.mjs) |
| [`reviews/`](reviews/) | design reviews of built milestones: [`M0.md`](reviews/M0.md), [`M1.md`](reviews/M1.md) (screenshots in `reviews/M0/`, `reviews/M1/`) |

Run the prototypes: `python3 -m http.server 4302 --bind 127.0.0.1` from the
repo root, open `http://127.0.0.1:4302/docs/design/prototypes/ask.html?as=jana`.
Query parameters: `as=jana|marek`, `state=…` (listed at the top of each file),
`theme=light|dark`.

## Iterations (what looking at the screenshots changed)

| Iteration | Found in the screenshot | Fix |
|---|---|---|
| Tokens 1 | 2 pairs under 3:1, 9 light tokens outside sRGB | lowered accent chroma to 0.13, darkened hatch and ring (script now 94/94) |
| Ask 1 | gap between citation marker and punctuation; source rows misaligned; demo box text wrapping; flash ring too heavy at rest; PDF page glaring in dark | marker margin, borders on `li`, demo box restructured, ring only right after a jump (1.5 px), page dimmed to 0.86 |
| Ask 2 | 24 px horizontal overflow at 375 in two states (long Czech button labels) | button rows wrap; quiet buttons may wrap text; overflow audit script |
| Documents 1 | drive heading invisible (`text-page` resolved to the paper colour); double space in "Nahrát dokument"; edged rows misaligned | renamed `--color-page*` → `paper*`; label wrapping; edge lives in the gutter |
| Documents 2 | visibility mark on the right truncated titles at 375; review fields below the fold on phones; selection colour on phones | mark moved under the title; processing collapsed to one line on phones; selection only in split view |
| Documents 3 | page links 17×16 px; action row wrapping to 2 lines | page links became 44 px ghost buttons; 3-column action grid on phones |
| Inbox 1 | em dashes in Czech titles looked like double spaces; draft below the fold on phones | spaced en dash everywhere in Czech; owner message collapses to 4 lines |
| Inbox 2 / tablet | sticky send bar floated 56 px above the bottom at 768 and covered the rail | bar anchored at 0 and offset by the rail width on tablets |
| Home 1 | "Všechny termíny" link 20 px tall | 44 px minimum on touch |

## Handoff checklist

- [x] **Every token and rule traces to a principle or a cited source** —
  `02-design-system.md` § 1 table and inline `[S…]` IDs; `tokens.css` comments.
- [x] **Contrast verified by script for light and dark** — 94/94 pairs pass,
  all tokens inside sRGB (`node docs/design/tools/check-contrast.mjs`).
- [x] **Every screen has every state, at three widths** — specified for all 17
  screens in `04-screens.md` (D ≥ 1280 / T 768 / P 375). Prototyped and
  screenshotted: Ask, Documents + Review, Inbox, Home (375 + 1440, light +
  dark; 768 for Ask and Inbox; 12 extra state screenshots). Registers,
  deadlines, settings, consent and landing are specified, not prototyped.
- [x] **Touch targets ≥ 44 × 44** on phones — audited with Playwright on all
  phone prototypes (0 targets under 44 px outside inline text); pointer targets
  ≥ 24 px; inline citation markers have a 28 px hit area.
- [x] **Visible `:focus-visible` and reduced-motion variants** — base layer in
  `tokens.css`; components use `motion-safe:`; every motion has a fade or
  instant fallback (`02` § 7).
- [x] **Real copy everywhere; Czech diacritics render** — fictional but
  realistic data, no placeholders; diacritics checked in
  `screenshots/type-specimen.png` and every screenshot.
- [x] **No hard-ban pattern in the prototypes** — checked on the screenshots:
  no gradients/glow/glass (1), no emoji or sparkle icons (2), no template
  landing (3, landing specified as prose + real screenshot), lists not cards
  (4), Tailwind palette/radius/shadows reset (5), no placeholder copy (6), no
  illustrations or stock photos (7), badges restricted to four families and
  one accent (8), no decorative motion (9), warm graphite dark mode with a soft
  accent (10), left-aligned grouped layouts (11), empty states and errors that
  teach and offer a next step (12).
- [x] **Final screenshots in `docs/design/screenshots/`.**

## Open points for the engineer

- Prompt v1 contract: the answer's first paragraph is a one-sentence verdict
  (rendered as `lead`); the UI depends on it (`03` C§22.3).
- The seed watermark should use the Czech en dash:
  `SYNTETICKÝ DOKUMENT – vytvořeno pro demo`.
- `check-contrast.mjs --strict` can join CI next to lint.
- Accept, amend or reject [`adr-draft-ui-primitives.md`](adr-draft-ui-primitives.md)
  in M0 and record it as ADR 0012.

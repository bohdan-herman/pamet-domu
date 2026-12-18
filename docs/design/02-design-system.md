# Paměť domu — design system

> Stage: DESIGN · Date: 2026-12-08 · Author: design-director.
> Tokens: [`src/styles/tokens.css`](../../src/styles/tokens.css) (the single
> source). Principles P1–P5: [`01-direction.md`](01-direction.md) § 2.
> Sources `[S…]`: [`00-research.md`](00-research.md).

## 0. How to wire it (for the engineer, M0.2)

```css
/* src/styles/globals.css */
@import "tailwindcss";
@import "./tokens.css";
```

```ts
// src/app/[locale]/layout.tsx
import { Public_Sans, Source_Serif_4 } from "next/font/google";
const sans = Public_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-public-sans", display: "swap" });
const serif = Source_Serif_4({ subsets: ["latin", "latin-ext"], variable: "--font-source-serif", display: "swap", axes: ["opsz"] });
// <html lang={locale} data-theme={theme ?? undefined} className={`${sans.variable} ${serif.variable}`}>
// <meta name="theme-color" content="#fbfaf7" media="(prefers-color-scheme: light)">
// <meta name="theme-color" content="#141210" media="(prefers-color-scheme: dark)">
```

- Theme: the OS decides by default (`color-scheme: light dark` + `light-dark()`
  tokens). A user setting writes `data-theme="light|dark"` on `<html>` from a
  cookie during SSR, so there is no flash and no script. `dark:` exists as a
  custom variant but should be rare — tokens already switch.
- Tailwind defaults for colour, radius, shadow, text size, easing, font and
  animation are **reset** in `tokens.css`; `indigo-500`, `rounded-lg`,
  `text-xl`, `shadow-md` do not compile. That is the guard against ban 5.
- Token names must not collide across namespaces: a colour named like a text
  size (`--color-page` vs `--text-page`) makes `text-page` ambiguous. Found in
  prototype iteration 2 (the drive heading turned paper-white); PDF colours are
  therefore `paper`, `paper-ink`, `highlight-paper`.

## 1. Traceability

| Token group | Principle | Sources |
|---|---|---|
| Paper neutrals, one ink accent, stamp, marker | Calm (personality); P3 | [S1] [S6] [S7] [S8] [S15] |
| Verification colours share lightness | P1, P5 | [S8] [S32] |
| Colourless visibility marks | P2 | [S16] [S17] [S25] (1.4.1 use of colour) |
| Serif for verbatim text | P3 | [S34] [S35] [S42] |
| Fixed type scale 1.125, reading width 680 px | P4 | [S2] [S9] [S5] |
| 44 px touch targets, 4 px grid | P4 | [S11] [S12] [S25] |
| Borders before shadows | Calm | [S1] [S15] |
| Productive motion, reduced-motion first | Quiet and causal | [S20] [S22] [S23] [S24] [S11] |

## 2. Colour

All colours are OKLCH inside the sRGB gamut (no P3-only colours, so nothing
clips differently in Safari and Chrome [S6]). Each role is a `light-dark()`
pair designed per theme.

### 2.1 Neutral roles ("paper", hue 85)

| Role (`--color-*`) | Light | Dark | Use |
|---|---|---|---|
| `canvas` | L 0.985 | L 0.185 | App background |
| `surface` | 0.968 | 0.215 | Sidebar, table header, quote well, side panel |
| `raised` | 0.995 | 0.245 | Inputs, popovers, dialogs, sheets (lighter than canvas in both themes, so overlays lift without heavy shadow) |
| `subtle` | 0.945 | 0.265 | Chips, secondary buttons, skeleton |
| `hover` | 0.925 | 0.29 | Hover on neutral elements |
| `pressed` | 0.90 | 0.32 | Pressed, neutral selection |
| `line` | 0.885 | 0.32 | Separators, decorative borders (no contrast requirement) |
| `line-strong` | 0.64 | 0.56 | Control boundaries — inputs, checkboxes, radio, the composer (≥ 3:1) |
| `ink` | 0.225 | 0.93 | Primary text |
| `ink-muted` | 0.50 | 0.72 | Secondary text, placeholders, helper text (≥ 4.5:1 on every background except `pressed`) |
| `ink-faint` | 0.66 | 0.50 | Disabled text only (WCAG-exempt), list markers |

Rules: `ink-muted` never sits on `pressed` or `highlight`; only `ink` goes on
the marker. Hover changes background, not text colour, except in navigation.

### 2.2 The accent (ink blue, hue 250)

| Role | Light | Dark | Use |
|---|---|---|---|
| `accent` | L 0.48 C 0.13 | L 0.72 C 0.12 | Primary button, selected checkbox/switch/radio, the tab underline, progress |
| `accent-hover` | 0.43 | 0.77 | Primary button hover |
| `on-accent` | near white | warm near black | Text on `accent` (dark theme uses dark text on a lighter ink: no neon, no glow) |
| `accent-ink` | 0.47 | 0.79 | Links, current nav item, citation numbers |
| `accent-subtle` | 0.95 | 0.28 | Selected row, current nav item, citation chip |
| `accent-line` | 0.80 | 0.45 | Border of a selected chip/filter |
| `focus` | 0.55 | 0.72 | Focus ring |

The accent is spent on: the one primary action per view, selection, focus,
links and citation numbers. Never on headings, icons for decoration, charts or
"AI" marking. A screen with two filled accent buttons fails review.

### 2.3 Semantic roles

| Family | Meaning in this product | `-subtle` (bg) | `-ink` (text) | solid | `-line` |
|---|---|---|---|---|---|
| success (hue 150) | **Ověřeno** (verified), done | L 0.955 | L 0.44 | L 0.55 (icons) | border |
| warning (hue 68–85) | **Ověřeno citací**, due within 7 days, budget nearly spent, board-only-citation warning | 0.955 | 0.47 | 0.65 (dots) | border |
| danger (hue 27) | **Neověřeno**, overdue, failed, destructive | 0.955 | 0.48 | 0.53 (destructive button, error icon) | border |
| info | = accent | | | | |

Semantic colour always comes with an icon and a word [S16, S17, S25 1.4.1].

### 2.4 Contrast — verified by script

Run `node docs/design/tools/check-contrast.mjs` (zero dependencies; reads
`tokens.css`, converts OKLCH → sRGB with Björn Ottosson's matrices, applies the
WCAG 2.2 relative-luminance formula [S25]). `--strict` exits 1 on failure — the
engineer can add it to CI. Output on 2026-12-08:

| Pair | Used for | Min | Light | Dark |
|---|---|---|---|---|
| `ink` on `canvas` | body text | 4.5:1 | 16.39 ✓ | 15.17 ✓ |
| `ink` on `surface` | text on sidebar / table header | 4.5:1 | 15.60 ✓ | 14.26 ✓ |
| `ink` on `raised` | text in inputs, dialogs, sheets | 4.5:1 | 16.87 ✓ | 13.21 ✓ |
| `ink` on `subtle` | chip / secondary button label | 4.5:1 | 14.57 ✓ | 12.46 ✓ |
| `ink` on `hover` | hovered row text | 4.5:1 | 13.72 ✓ | 11.49 ✓ |
| `ink` on `pressed` | pressed / neutral-selected text | 4.5:1 | 12.70 ✓ | 10.33 ✓ |
| `ink` on `accent-subtle` | selected row text | 4.5:1 | 14.82 ✓ | 11.85 ✓ |
| `ink` on `highlight` | cited passage on marker | 4.5:1 | 13.59 ✓ | 7.49 ✓ |
| `ink-muted` on `canvas` | secondary text | 4.5:1 | 5.75 ✓ | 7.51 ✓ |
| `ink-muted` on `surface` | secondary text on sidebar | 4.5:1 | 5.47 ✓ | 7.06 ✓ |
| `ink-muted` on `raised` | placeholder, helper text | 4.5:1 | 5.92 ✓ | 6.54 ✓ |
| `ink-muted` on `subtle` | secondary text in chips | 4.5:1 | 5.11 ✓ | 6.17 ✓ |
| `ink-muted` on `hover` | secondary text in hovered row | 4.5:1 | 4.81 ✓ | 5.69 ✓ |
| `ink-muted` on `accent-subtle` | secondary text in selected row | 4.5:1 | 5.20 ✓ | 5.87 ✓ |
| `accent-ink` on `canvas` | links | 4.5:1 | 6.54 ✓ | 9.70 ✓ |
| `accent-ink` on `surface` | links / active nav on sidebar | 4.5:1 | 6.23 ✓ | 9.12 ✓ |
| `accent-ink` on `raised` | links in popovers | 4.5:1 | 6.73 ✓ | 8.45 ✓ |
| `accent-ink` on `accent-subtle` | active nav item label | 4.5:1 | 5.91 ✓ | 7.58 ✓ |
| `on-accent` on `accent` | primary button label | 4.5:1 | 6.36 ✓ | 7.63 ✓ |
| `on-accent` on `accent-hover` | primary button hover | 4.5:1 | 7.89 ✓ | 9.13 ✓ |
| `success-ink` on `success-subtle` | “Ověřeno” badge | 4.5:1 | 6.58 ✓ | 9.16 ✓ |
| `success-ink` on `canvas` | success text | 4.5:1 | 7.10 ✓ | 11.13 ✓ |
| `warning-ink` on `warning-subtle` | “Ověřeno citací” badge, due soon | 4.5:1 | 6.15 ✓ | 9.82 ✓ |
| `warning-ink` on `canvas` | warning text | 4.5:1 | 6.72 ✓ | 12.10 ✓ |
| `danger-ink` on `danger-subtle` | “Neověřeno” badge, error banner | 4.5:1 | 6.19 ✓ | 8.13 ✓ |
| `danger-ink` on `canvas` | inline field error | 4.5:1 | 6.80 ✓ | 9.60 ✓ |
| `danger-ink` on `raised` | error inside input / dialog | 4.5:1 | 7.00 ✓ | 8.36 ✓ |
| `on-danger` on `danger` | destructive button label | 4.5:1 | 5.62 ✓ | 5.13 ✓ |
| `stamp` on `canvas` | SYNTETICKÝ DOKUMENT stamp | 4.5:1 | 6.86 ✓ | 9.00 ✓ |
| `stamp` on `raised` | stamp on viewer sheet | 4.5:1 | 7.06 ✓ | 7.84 ✓ |
| `line-strong` on `canvas` | input / checkbox border | 3:1 | 3.22 ✓ | 4.01 ✓ |
| `line-strong` on `raised` | input border in dialogs | 3:1 | 3.32 ✓ | 3.49 ✓ |
| `line-strong` on `surface` | control border on sidebar | 3:1 | 3.07 ✓ | 3.76 ✓ |
| `focus` on `canvas` | focus ring | 3:1 | 4.65 ✓ | 7.56 ✓ |
| `focus` on `raised` | focus ring in overlays | 3:1 | 4.79 ✓ | 6.58 ✓ |
| `focus` on `surface` | focus ring on sidebar | 3:1 | 4.42 ✓ | 7.10 ✓ |
| `accent` on `canvas` | primary button boundary, selected checkbox | 3:1 | 6.26 ✓ | 7.56 ✓ |
| `accent` on `raised` | switch on, in dialogs | 3:1 | 6.45 ✓ | 6.58 ✓ |
| `success` on `canvas` | verified icon | 3:1 | 4.40 ✓ | 7.36 ✓ |
| `warning` on `canvas` | due-soon dot / icon | 3:1 | 3.20 ✓ | 9.15 ✓ |
| `danger` on `canvas` | overdue dot, error icon | 3:1 | 5.54 ✓ | 3.53 ✓ |
| `danger` on `raised` | error border on input | 3:1 | 5.70 ✓ | 3.07 ✓ |
| `highlight-edge` on `highlight` | flash ring around passage | 3:1 | 3.43 ✓ | 4.92 ✓ |
| `highlight-edge` on `raised` | flash ring against page | 3:1 | 4.26 ✓ | 8.68 ✓ |
| `vis-hatch` on `canvas` | board-only hatch lines (supplementary cue) | 3:1 | 3.35 ✓ | 3.38 ✓ |
| `paper-ink` on `paper` | PDF page text (both themes) | 4.5:1 | 16.87 ✓ | 16.87 ✓ |
| `paper-ink` on `highlight-paper` | highlighted passage on a PDF page | 4.5:1 | 12.77 ✓ | 12.77 ✓ |

**94/94 checks pass. All tokens are inside the sRGB gamut.** Two iterations
were needed: the first run failed `highlight-edge` on `highlight` (2.92) and
`vis-hatch` on `canvas` (2.98) and flagged nine light tokens outside sRGB
(accent chroma 0.14 at L 0.48 exceeds the gamut); all were fixed in tokens.

sRGB hex equivalents (for Figma, the PWA manifest and `theme-color`):
`canvas` #fbfaf7 / #141210 · `ink` #1f1b17 / #eae8e3 · `accent` #0c60a3 /
#67aaed · `success` #33854a / #5cb572 · `warning` #c67c0c / #e8aa4e ·
`danger` #be2f2c / #c13c36 · `highlight` #f8e68e / #54470d · `stamp` #8a4338
/ #eba295. Full list: `node docs/design/tools/check-contrast.mjs --swatches`.

### 2.5 Special roles

| Role | Value | Rule |
|---|---|---|
| `highlight` | marker yellow (dim olive in dark) | Cited passage in text views; only `ink` text on it |
| `highlight-edge` | 1.5 px ring | The flash ring after a citation jump; fades by opacity in `--duration-highlight` |
| `paper` / `paper-ink` / `highlight-paper` | constant (not themed) | A PDF page is paper in both themes; dark theme dims the page to `brightness(0.86)` instead of inverting it (stamps and signatures stay true) |
| `stamp` | muted red-brown | Only for the synthetic / official-text stamp |
| `vis-hatch` | neutral | Lines of the board-only hatch and unit-only dots |
| `scrim` | 36 % warm black / 62 % in dark | Behind modal sheets and dialogs |

## 3. Typography

Families and reasons: [`01-direction.md`](01-direction.md) § 3. Scale: ratio
**1.125** (major second) from 14 px, rounded to whole pixels [S9]. Fixed sizes
in the app; fluid `clamp()` only on the landing page (`text-hero`,
`text-intro`, rows at the end of the table) [S5].

| Token (`text-*`) | Size / line height | Tracking | Weight | Where |
|---|---|---|---|---|
| `caption` | 12 / 16 | +0.01em | 400–600 | Timestamps, meta lines, badges, stamp, tab-bar labels |
| `sm` | 14 / 20 | 0 | 400–500 | Desktop UI: tables, sidebar, buttons, list titles |
| `base` | 16 / 24 | 0 | 400 | Reading text (answers, threads), inputs, all phone body text |
| `lead` | 18 / 26 | −0.003em | 500 | The answer's verdict; quote in the phone viewer |
| `title` | 20 / 28 | −0.006em | 600 | Section titles, sheet and pane titles |
| `heading` | 25 / 32 | −0.012em | 600 | Page titles on phones |
| `page` | 28 / 34 | −0.015em | 600 | Page titles on desktop |
| `display` | 32 / 38 | −0.02em | 600 | Maximum in the app (sign-in, empty building) |
| `hero` (landing only) | 32 → 56 fluid / ×1.15 | −0.02em | 600 | Landing H1; 1.15 checked with Ř Č Ž Š under descenders (M0 review) |
| `intro` (landing only) | 18 → 22 fluid / ×1.5 | 0 | 400 | Landing lede, `ink-muted`, `max-w-reading` |

The wordmark "Paměť domu" is `font-serif text-lead font-semibold
tracking-[-0.01em]` (sidebar, landing header, system pages); the rail and the
app icon use the serif "P" alone (§ 11.1).

Rules:
- Body line length 60–75 characters: reading columns use
  `max-w-(--container-reading)` (680 px ≈ 68 characters at 16 px) [S2].
- `font-variant-numeric: tabular-nums` on `time`, `data`, `td`, `th` and
  `[data-num]` (in `tokens.css` base layer); right-align numbers in tables.
- Serif (`font-serif`) only for verbatim document text — `blockquote`, `q`,
  `[data-verbatim]` get it automatically. Quotes in chips and popovers: `sm`
  serif; in the viewer header: `base` (desktop) / `lead` (phone).
- Inputs are ≥ 16 px on touch devices (`pointer-coarse:text-base`) so iOS does
  not zoom [S14].
- Truncation: list titles clamp to two lines (`line-clamp-2`), never one line on
  phones; the full title is in the detail view and in `title` for desktop.
- Czech hyphenation is off (`hyphens: manual`): legal terms must not split.

## 4. Space, layout, density

- **Spacing:** 4 px base (`--spacing: 0.25rem`). Allowed steps: 1, 1.5, 2, 2.5,
  3, 4, 5, 6, 8, 10, 12, 16, 20, 24 (4–96 px). Rhythm rule: 8 px inside a group,
  16–24 px between groups, 32–40 px between sections.
- **Breakpoints:** phone < 768 px (`md`); tablet 768–1023; split views from
  1024 (`lg`); full sidebar and side panels from 1280 (`xl`).
- **Containers:** `reading` 680 px, `content` 1040 px, `wide` 1280 px.
- **Page padding:** 16 px phone, 24 px tablet, 20–40 px desktop panes.
- **App frame:**

| Width | Navigation | Content |
|---|---|---|
| < 768 | top bar 52 px + bottom tab bar 56 px (+ safe area) | one column; detail views are pushed pages |
| 768–1023 | navigation rail 80 px (icon + label) | one column; list → detail pushed |
| 1024–1279 | rail | split view: list 26–30rem + detail |
| ≥ 1280 | sidebar 248 px | split view; Ask gets a 520 px source panel |

- **Density:** owner views use 56 px list rows on phones. Board tables: **40 px
  comfortable** (default) and **32 px compact** (Carbon md/sm [S19]), header
  matches the row height; on touch devices rows are never under 44 px.

## 5. Radius

Three values plus `full` [`tokens.css`]:

| Token | px | Use |
|---|---|---|
| `rounded-control` | 6 | Buttons, inputs, chips, badges, menu items, kbd |
| `rounded-container` | 10 | Popovers, menus, panels, dialogs, toasts, the composer |
| `rounded-sheet` | 16 | Top corners of bottom sheets |
| `rounded-full` | — | Avatars, unread dots, switch track |

Nesting rule: inner = outer − padding. A menu (10) with 4 px padding has items
of 6 ✓. A composer (10) with 6 px padding holds a send button of 6 — rounded
down to `control` ✓. Exception: the stamp has **0** radius (it imitates a
rubber stamp).

## 6. Elevation

1. **Separation by background step and a 1 px `line`** — canvas vs surface vs
   raised. No card wraps a list; lists are rows separated by hairlines (ban 4).
2. **Shadows only on things that float above the page:** `shadow-overlay`
   (popover, menu, tooltip, toast) and `shadow-modal` (dialog, sheet). Both are
   two-layer, warm-tinted and soft; in dark theme they become near-black and
   the `raised` surface step does the work.
3. `shadow-sticky` is a hairline under sticky headers, shown only after scroll.
4. Never: a shadow on a card in a list, a shadow inside a shadow, a coloured
   glow.

## 7. Motion

| Token | Value | Use |
|---|---|---|
| `--duration-fast` | 100 ms | Colour state changes (hover, press), checkbox tick |
| `--duration-base` | 150 ms | Tooltip, popover, menu, stage tick, chip highlight |
| `--duration-moderate` | 200 ms | Dialog, toast, side panel, list row insert |
| `--duration-slow` | 300 ms | Bottom sheet to a detent |
| `--duration-highlight` | 1200 ms | Flash ring on a cited passage fades (opacity only) |
| `--ease-enter` | `cubic-bezier(0, 0, 0.38, 0.9)` | Things appearing (Carbon productive entrance) [S20] |
| `--ease-exit` | `cubic-bezier(0.2, 0, 1, 0.9)` | Things leaving for good |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0.38, 0.9)` | Things that stay on screen and change |
| `--ease-spring` | `linear()` sampling of 1 − e^(−6t) | Sheet release after a drag: continues at the finger's speed, no overshoot |

Rules:
1. Animate only `transform` and `opacity`; state colour transitions ≤ 100 ms are
   allowed on `background-color`/`color`/`border-color`; never `transition:
   all`, never width/height/top/left [S14].
2. Motion is opt-in: components put transitions inside `motion-safe:`; the
   reduce-motion block in `tokens.css` is the backstop [S24]. Reduced motion
   replaces slides with a 100 ms cross-fade [S11].
3. Every animation is interruptible: sheets follow the finger, a second tap
   reverses a half-open popover; no animation blocks input [S22].
4. Nothing animates on page load; no entrance choreography; no skeleton shimmer
   (a gentle opacity pulse, off under reduced motion) [S4].
5. Keyboard-driven actions are not animated: j/k in Review and Inbox, ⌘K
   open/close, tab switches [S23].
6. Loading indicators wait 300 ms before showing and stay ≥ 500 ms once shown
   [S14].
7. Streaming text appears as it arrives; no per-token fade; a static 2 px caret
   marks the end (no blinking — WCAG 2.2.2).

Motion catalogue (where each one explains something): citation jump (viewer
slides from the chip side 200 ms `enter`; passage scrolled into view instantly;
ring fades 1200 ms), sheet open (300 ms `enter`) and release (`spring`), stage
tick in ingestion (check scales 0.9 → 1 and fades in, 150 ms), toast (fade +
8 px rise, 200 ms; exit fade 150 ms), confirmed field collapses (height is not
animated: the row is replaced, then the next row gets focus; 100 ms fade).

## 8. Visibility language, provenance and trust marks

### 8.1 Visibility marks (P2)

| Visibility | Icon (Lucide) | Label cs / en | Edge on rows | Where shown |
|---|---|---|---|---|
| Board only | `lock-keyhole` | Jen výbor / Board only | hatched 3 px (`--pattern-board`) | everywhere for board users; owners never see such items |
| All owners | `users` | Všichni vlastníci / All owners | none | board views; omitted in owner views (it is their default) [S17] |
| One unit | `door-closed` | Jen jednotka 12 / Unit 12 only (short: Jen jedn. 12) | dotted 3 px (`--pattern-unit`) | board views and the owner of that unit |

- The mark is text + icon in `caption` `ink-muted`; it is **not** a badge and
  not a link. In dense rows it moves under the title (never squeezes the title).
- Citation chips that point to board-only sources show the lock inside the chip
  and a hatched underline; the source row in "Zdroje" gets the hatched edge and
  the sentence "Jen výbor – vlastníci tento zdroj nevidí".
- The upload dialog has **no preselected visibility** (P2); the publish step is
  separate and names the audience ("uvidí všech 48 jednotek").
- Never show counts or titles of things the viewer cannot see (the database
  returns `not_found`; the UI follows suit).

### 8.2 Verification badges (P1, P5)

| State (`verification_status`) | Badge cs / en | Colour | Icon |
|---|---|---|---|
| `verified_exact`, `verified_normalized`, `verified_relocated` | Ověřeno / Verified | success | `check` |
| `verified_by_citation` | Ověřeno citací / Verified by citation | warning | `quote` |
| `unverified` | Neověřeno / Unverified | danger | `circle-alert` |
| `edited_by_board` | Upraveno výborem / Edited by the board | neutral | `pencil` |

A tooltip/popover on the badge explains the method in one sentence
("Citát jsme našli doslova na straně 5."). `verified_relocated` adds "na
sousední straně". Owners see only confirmed values and no badge.

### 8.3 Stamps and provenance labels

- **Stamp** (`.stamp`): uppercase `caption` 600, tracking 0.06em, 1 px border in
  `currentColor`, radius 0, colour `stamp`. Texts: `SYNTETICKÝ DOKUMENT`,
  `ÚŘEDNÍ TEXT` (+ "staženo 8. 12. 2026"), `UPRAVENÝ ÚŘEDNÍ VZOR` (+ "nahrazeno").
  Shown in: drive rows, document header, viewer header, citation popover. Not in
  every citation chip (noise).
- **Provenance labels** (text, not badges): `Návrh AI` (drafted reply, pen-line
  icon), `Vytěženo AI` (extracted field group), `Přepsáno AI` (document text
  from AI transcription, `scan-text` icon), `Návrh AI upravený výborem` (sent
  reply meta line).
- **Provisional edge** (P5): pending AI output has a 2 px dashed left edge
  (`line-strong`) or a dashed container; confirmed items get a solid edge or
  none.

## 9. Formats (cs-CZ and en)

| Kind | Czech | English | Implementation |
|---|---|---|---|
| Date | `8. 12. 2026` | `8 Dec 2026` | `Intl.DateTimeFormat(locale, {day:"numeric", month:"numeric"/"short", year:"numeric"})`, then replace spaces with U+00A0 [S36, S38] |
| Date in running text | `14. června 2021` | `14 June 2021` | `month: "long"` |
| Short date (this year) | `5. 12.` | `5 Dec` | omit year when it is the current year |
| Weekday + date | `út 15. 12.` | `Tue 15 Dec` | `weekday: "short"` |
| Time | `20:41` | `20:41` | 24-hour in both locales (Czech audience) |
| Relative | `dnes 20:41`, `včera`, `za 7 dní`, `po termínu 12 dní` | `today 20:41`, `yesterday`, `in 7 days`, `12 days overdue` | `Intl.RelativeTimeFormat(locale, {numeric:"auto"})`; absolute date always visible next to it or in `title`/long-press |
| Range | `8:00–12:00`, `16.–17. června` | `8:00–12:00` | unspaced en dash |
| Money | `1 234 567,50 Kč`, `4 850 Kč/měs.` | `CZK 1,234,567.50` | `Intl.NumberFormat(locale, {style:"currency", currency:"CZK"})` (NBSP group separator); whole crowns without `,00` in tables |
| AI spend | `1,84 US$` | `$1.84` | currency USD; 2 decimals |
| Percent | `68,2 %` | `68.2%` | space before % in Czech [S37] |
| Share | `25/4 850` or `0,52 %` | same | shares as fractions from the DB; never floats |
| Pages | `s. 6`, `strana 6 z 18` | `p. 6`, `page 6 of 18` | |
| Paragraph | `§ 1206`, `§§ 1158–1222` | same | NBSP after § |
| Units | `20 MB`, `3. NP` | `20 MB`, `3rd floor` | NBSP |

## 10. Exceptions to "tokens only"

Arbitrary values are allowed only here; anything else is a review finding.

| Exception | Where | Why |
|---|---|---|
| `text-[0.5625rem]`–`text-[0.8125rem]` | inside a rendered PDF page mock (prototypes only) | simulates a scaled A4 page; the app renders real pages with pdf.js |
| `w-[32.5rem]` side panel, `w-[26rem]–[34rem]` list panes | split views | pane widths are layout constants (`--sidebar-width` style); move to CSS variables in code |
| `-ml-3 pl-3` on edged rows | rows with a visibility edge | the 3 px edge lives in the gutter so content stays aligned |
| `[--edge-inset:…]` | compact rows with an edge | shortens the edge to fit a 32 px row |
| radius 0 | stamp | rubber-stamp metaphor |
| `brightness(0.86)` | PDF page in dark theme | dims paper without inverting the document |
| `tracking-[-0.01em]` | serif wordmark | Source Serif 4 at 18 px needs slightly tighter set than the `lead` sans tracking |
| accent outside actions | app icon "P" (§ 11.1) | identity outside the UI; the icon is "blue ink on paper" |
| `tracking-[0.08em]` | invite code (field, result sheet, print sheet) | C§2 invite variant: grouped codes are read aloud and copied by hand (M1 review) |
| `pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+…)]`, `max-h-[90dvh]` | app main area above the tab bar; bottom sheets | safe-area arithmetic has no token form (M1 review) |

## 11. Icons

- **Lucide** only (`lucide-react`, tree-shaken per icon) [S45]; stroke
  **1.75** everywhere; sizes **16** (inline, badges 14), **20** (navigation,
  buttons on desktop), **24** (tab bar).
- Icons support labels and rarely replace them. Icon-only buttons are allowed
  for: close (`x`), send (`arrow-up`), more (`ellipsis`), previous/next page,
  copy — each with `aria-label` and a tooltip on desktop.
- Optical alignment: icons in buttons are vertically centred on the cap
  height (Public Sans cap height ≈ 0.71 em); nudge −0.5 px where the icon is
  visually low.
- Fixed meanings: `lock-keyhole` = board only, `users` = all owners,
  `door-closed` = one unit, `check` = verified, `quote` = verified by citation,
  `circle-alert` = unverified/error, `pen-line` = AI draft, `scan-text` = AI
  transcription, `history` = superseded, `layers` = the permission lens,
  `message-circle-question` = ask the board.
- Banned: `sparkles`, `wand`, `bot`, emoji (ban 2).

### 11.1 App icon (added in the M0 review)

The wordmark reduced to its initial — no new artwork (`01-direction.md` § 3):
a serif **"P" in blue ink on paper**. The "P" is drawn after Source Serif 4
Semibold at optical size 8 (slab-like serifs, hairlines ≥ 1/16 of the tile, so
it survives 16 px), as a path: favicons cannot load web fonts.

| File (source in [`assets/app-icon/`](assets/app-icon/)) | Size | Tile | "P" cap height | Use |
|---|---|---|---|---|
| `icon.svg` | vector (512 grid) | `canvas` #fbfaf7, radius 96 (18.75 %), 6-unit `line` #dbd9d3 edge | 62 % | browser tab (SVG favicon), manifest `any` |
| `favicon.ico` | 16 + 32 + 48 (PNG inside) | from `icon.svg` | 62 % | legacy `/favicon.ico` requests, crawlers [S49] |
| `apple-icon.png` | 180 × 180, opaque | full bleed, no radius (iOS masks it) | 54 % | iOS home screen |
| `icon-192.png`, `icon-512.png` | 192, 512 | as `icon.svg`, transparent corners | 62 % | manifest `purpose: "any"` |
| `icon-maskable-512.png` | 512, opaque | full bleed | 46 % (inside the 40 %-radius safe circle [S50]) | manifest `purpose: "maskable"` |

- Colours: "P" `accent` light #0c60a3 on `canvas` light #fbfaf7 (6.26:1). One
  version for light and dark browser chrome: the paper tile is the contrast
  carrier on dark tab strips (a bare blue "P" on #202124 would be ~2.5:1).
- Optical centring: the glyph box is centred, then moved +2 % right and +1 %
  down (the bowl makes the "P" top-right heavy).
- This is the only place the accent appears outside an action, link,
  selection or focus (exception, § 10).
- Rebuild: the SVGs are generated from one path; PNG/ICO are rendered from
  them at 1× (see `reviews/M0.md`, M-4).

## 12. Accessibility baseline

- Focus: `:focus-visible` 2 px `focus` outline, offset 2 px (inputs: inset −1 px
  so a scroll container never clips it). Sticky bars reserve
  `scroll-padding-top/bottom` so focus is never hidden (WCAG 2.4.11) [S25].
- Targets: ≥ 44 × 44 px on touch (`--tap-min`), ≥ 24 × 24 px with spacing on
  pointer devices; inline citation markers have a 28 px hit area inside the line
  box (inline exception still met) [S11, S12, S25].
- Status messages: one polite live region per page (`role="status"`) for
  toasts, upload progress, "answer finished"; errors that block a task use
  `role="alert"` [S28].
- Colour is never the only carrier: every semantic colour has an icon and a
  word; visibility has icon + label + pattern.
- Language: `<html lang>` per locale; quotes from Czech documents inside the
  English UI get `lang="cs"`.
- Zoom: no `maximum-scale`; layouts reflow at 320 px (1.4.10).

## 13. Dark theme

Designed separately, checked by the same script:

- Canvas is warm graphite L 0.185 (#141210), not black; `raised` is *lighter*
  than canvas so overlays read without shadow.
- The accent gets lighter (L 0.72) and takes dark text; chroma drops to 0.12 so
  it is not neon (ban 10).
- `-subtle` semantic backgrounds become deep tinted (L 0.26–0.27), `-ink`
  becomes light (L 0.80–0.86).
- The marker becomes dim olive (L 0.40) — readable at night without glare; on
  PDF pages the light marker stays because the page itself stays paper.
- `theme-color` meta follows the theme (§ 0).

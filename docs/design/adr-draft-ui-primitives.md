# ADR draft — headless UI primitives: Base UI

- Status: **proposal** from design-director, for the engineer to accept,
  amend or reject in M0 and record as `docs/adr/0012-…` (the engineer owns ADRs)
- Date: 2026-12-08
- Related: [`03-components.md`](03-components.md),
  [`02-design-system.md`](02-design-system.md), architecture § 12 (JS budgets),
  roadmap M0.8 (CSP with nonces)

## Context

The component spec needs accessible behaviour we should not hand-roll:
dialog and bottom sheet (with swipe and detents), popover, tooltip, menu,
select, combobox and autocomplete (command palette), tabs, toast, switch,
checkbox, radio group, form fields. Constraints:

- **JS budgets:** `/ask` ≤ 130 KB gzip, `/b/:id` ≤ 150 KB, `/documents` ≤
  170 KB (architecture § 12). Primitives must tree-shake per component.
- **CSP with nonces** (M0.8): libraries that inject inline `<style>` need a
  nonce hook.
- **Mobile sheets** are central (viewer, lens, upload, reply composer, filters)
  and need swipe-to-dismiss, detents and an on-screen-keyboard inset.
- **Styling** is ours: tokens only, no library theme to fight.
- Facts checked 2026-12-08: Base UI v1.9.0 (released 9 Oct 2026) ships 35
  components incl. Drawer, Combobox, Autocomplete, Toast, Field, Form and a
  `CSPProvider` ([llms.txt](https://base-ui.com/llms.txt)); its Drawer has
  `swipeDirection`, `snapPoints` and `--drawer-keyboard-inset` [S30]. vaul is
  marked unmaintained by its author [S31]. React Aria Components has the
  strongest i18n and a DropZone pattern [S29].

## Options

| | Base UI | React Aria Components | Radix Primitives (+ vaul) | shadcn/ui |
|---|---|---|---|---|
| Bottom sheet | Drawer: swipe, snap points, keyboard inset | Modal + own gesture code | vaul — unmaintained | uses Base UI's Drawer now |
| Combobox / command palette | Combobox, Autocomplete | ComboBox, Autocomplete | none (needs cmdk) | cmdk |
| Toast | yes | yes (newer) | yes | sonner |
| Table | — (plain `<table>`) | Table with keyboard grid | — | TanStack |
| CSP nonce hook | `CSPProvider` | n/a (no inline styles) | partial | — |
| Styling model | `className` + data attributes (`data-open`, `data-starting-style`) | render props / data attributes | data attributes | prestyled source |
| Bundle | small per component | larger (shared i18n/interactions) | small | depends |
| i18n strings | few built in; ours via next-intl | built-in localisation (incl. cs-CZ) | few | — |

## Proposal

1. **Base UI (`@base-ui/react`, pin `^1.9`)** for: Dialog, AlertDialog, Drawer
   (all phone sheets), Popover, PreviewCard (citation hover preview), Tooltip,
   Menu, Select, Combobox, Autocomplete (⌘K palette inside a Dialog), Tabs,
   Toast, Switch, Checkbox, RadioGroup, Field/Fieldset/Form, Progress, Meter,
   ScrollArea (viewer only). Wrap the app in `CSPProvider` with the request
   nonce.
2. **No table library in the MVP.** Registers sort and paginate on the server
   (keyset); a semantic `<table>` with `aria-sort` header buttons [S26] is
   enough. Add `@tanstack/react-virtual` only if a register shows > 500 rows at
   once.
3. **Drop zone:** our own component — a real `<button>` that opens the file
   picker plus drag-and-drop on the same element, announcing states through the
   page's live region, following React Aria's DropZone behaviour [S29].
4. **Icons:** `lucide-react` (per-icon imports).
5. **shadcn/ui** may be used only as a reference for composition; no copied
   styles (ban 5).
6. **Dates and numbers:** `Intl.*` with helpers in `src/lib/format.ts` that
   emit non-breaking spaces (02-design-system § 9); no date-picker in the MVP
   (dates are read, not entered — except the board's manual deadline, which
   uses a native `<input type="date">`).

## Consequences

- Good: one primitives library covers every overlay, including the sheet we
  need most; data attributes map cleanly to Tailwind variants
  (`data-[open]:`, `data-[starting-style]:opacity-0`); CSP nonces handled.
- Good: keeps `/ask` light — the chat route needs only Drawer, Popover,
  Tooltip and Toast.
- Bad: React Aria's ready-made Czech strings and Table keyboard model are not
  available; we write Czech labels ourselves (we must anyway for product copy)
  and build the table keyboard model where needed (Review uses j/k on a list,
  not a grid).
- Verify in M0: bundle size of Drawer + Dialog + Popover on `/ask`; Drawer
  behaviour on iOS Safari with the keyboard open (composer sheet); `CSPProvider`
  with Next.js 16 nonces.

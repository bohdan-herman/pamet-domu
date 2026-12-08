# 0012 — Headless UI primitives: Base UI

- Status: accepted (2026-12-08)
- Date: 2026-12-08
- Deciders: engineer (M0), proposal by design-director
  ([`../design/adr-draft-ui-primitives.md`](../design/adr-draft-ui-primitives.md))

## Context

The component spec ([`../design/03-components.md`](../design/03-components.md))
needs accessible dialogs, bottom sheets with swipe and detents, popovers,
tooltips, menus, select, combobox/autocomplete, tabs, toasts and form
controls. Constraints: per-route JS budgets, a strict nonce-based CSP, our
own tokens for styling, Czech and English strings.

Measured in M0 ([`../perf.md`](../perf.md)): Next.js 16.5 + React 19.3 alone
load 139 KB gzip on a page with no interactive component. Whatever library
we choose adds to that floor, so it must tree-shake per component.

## Decision

Accept the design-director's proposal:

1. **Base UI** (`@base-ui/react`, pinned when first installed, `^1.9` line)
   for Dialog, AlertDialog, Drawer, Popover, PreviewCard, Tooltip, Menu,
   Select, Combobox, Autocomplete, Tabs, Toast, Switch, Checkbox, RadioGroup,
   Field/Fieldset/Form, Progress, Meter and ScrollArea.
2. No table library in the MVP; semantic `<table>` with `aria-sort`.
3. Our own drop zone; `lucide-react` icons (per-icon imports); `Intl`
   formatting helpers in `src/lib/format.ts`; no date picker.
4. shadcn/ui only as a reference for composition.

The package is **installed with its first use (M1: sign-in and invite
dialogs)**, not in M0, so no unused dependency ships.

## Verification moved to the first use (M1)

- Bundle cost of Dialog + Drawer + Popover on the first route that needs
  them, against the route budget (`tests/e2e/budgets.spec.ts`).
- `CSPProvider` with the request nonce: our CSP (`style-src 'self'
  'nonce-…'`, no `unsafe-inline`) blocks inline `<style>` without a nonce
  *and* `style="…"` attributes in server-rendered HTML; styles set from
  JavaScript through the CSSOM (positioning) are allowed. The e2e suite
  already fails on any CSP violation in the console. The nonce reaches
  React through the `Content-Security-Policy` request header that
  `worker.ts` sets (read with `headers()` where a component needs it).
- Drawer on iOS Safari with the on-screen keyboard (composer sheet).

## Consequences

- Good: one primitives library for every overlay, including the sheet the
  phone layouts depend on; data attributes map to Tailwind variants; a nonce
  hook exists for CSP.
- Bad: no ready-made Czech strings (we write them anyway); a keyboard grid
  for tables is ours to build if ever needed.
- Fallback: React Aria Components for a primitive Base UI cannot provide
  accessibly; vaul is excluded (unmaintained).

## Links

- https://base-ui.com/llms.txt
- [`../design/adr-draft-ui-primitives.md`](../design/adr-draft-ui-primitives.md)

## As built — M1 (2026-12-08)

- `@base-ui/react` 1.9.0: Dialog (invite sheet), Menu + AlertDialog
  (member row actions). Cost on first use, gzip: Dialog ≈ 25 KB, Menu +
  AlertDialog ≈ 50 KB (floating-ui) — both on board-only settings pages,
  inside the amended budgets (`docs/perf.md`).
- CSP: Dialog, AlertDialog and Menu inject no `<style>`; positioning goes
  through the CSSOM, which our CSP allows. The e2e suite saw no violation.
  Only ScrollArea and Select render a `<style>` element (they need
  `CSPProvider` with the request nonce when first used).
- Sheets: below 1024 px the dialogs render as bottom sheets with CSS; drag,
  detents and the Drawer component come with the composer in M3.
- The invite form uses a native `<select>` for the unit (C§3 allows it in
  forms); Base UI Select waits for a place that needs search.

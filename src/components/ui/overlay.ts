/**
 * Overlay classes (C§8): a bottom sheet below 1024 px (300 ms) with its
 * grabber (36 × 4 px, line-strong), a centred dialog from 1024 px
 * (200 ms); fade + 8 px rise, only when motion is allowed. Never printed:
 * the invite sheet prints on its own (M1, M-6).
 */
export const backdropClass =
  "fixed inset-0 z-(--z-overlay) bg-scrim print:hidden motion-safe:transition-opacity motion-safe:duration-(--duration-moderate) data-starting-style:opacity-0 data-ending-style:opacity-0";

export const popupClass = [
  "fixed inset-x-0 bottom-0 z-(--z-overlay) flex max-h-[90dvh] flex-col gap-4 overflow-y-auto rounded-t-sheet bg-raised p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-modal outline-none print:hidden",
  "before:-mt-3 before:block before:h-1 before:w-9 before:shrink-0 before:self-center before:rounded-full before:bg-line-strong lg:before:hidden",
  "lg:inset-x-4 lg:top-1/2 lg:bottom-auto lg:mx-auto lg:max-w-lg lg:-translate-y-1/2 lg:rounded-container lg:pb-6",
  "motion-safe:transition-[opacity,translate] motion-safe:duration-(--duration-slow) motion-safe:ease-(--ease-enter) lg:motion-safe:duration-(--duration-moderate)",
  "data-starting-style:translate-y-2 data-starting-style:opacity-0 data-ending-style:opacity-0",
].join(" ");

/**
 * A dialog that grows (errors, a duplicate line): from 1024 px it hangs
 * from the top third instead of the centre, so it grows downwards and
 * never jumps (design review M8, m-15).
 */
export const popupTopClass = popupClass.replace(
  "lg:top-1/2 lg:bottom-auto lg:mx-auto lg:max-w-lg lg:-translate-y-1/2",
  "lg:top-[12vh] lg:bottom-auto lg:mx-auto lg:max-w-lg lg:max-h-[80dvh]",
);

/** Sheet and dialog actions: full width on phones (C§1 mobile), right-aligned from 1024 px. */
export const actionsClass = "flex flex-wrap justify-end gap-3 max-lg:[&>*]:flex-1";

/** Row menus (C§5 row actions): Base UI Menu popup and items. */
export const menuPopupClass =
  "min-w-56 rounded-container border border-line bg-raised p-1 shadow-overlay outline-none";
export const menuItemClass =
  "flex min-h-8 cursor-default items-center rounded-control px-2.5 text-sm text-ink outline-none select-none data-disabled:text-ink-faint data-highlighted:bg-hover pointer-coarse:min-h-11";

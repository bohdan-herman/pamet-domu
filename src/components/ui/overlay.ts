/**
 * Overlay classes (C§8): a bottom sheet below 1024 px, a centred dialog
 * from 1024 px; fade + 8 px rise, only when motion is allowed.
 */
export const backdropClass =
  "fixed inset-0 z-(--z-overlay) bg-scrim motion-safe:transition-opacity motion-safe:duration-(--duration-moderate) data-starting-style:opacity-0 data-ending-style:opacity-0";

export const popupClass = [
  "fixed inset-x-0 bottom-0 z-(--z-overlay) flex max-h-[90dvh] flex-col gap-4 overflow-y-auto rounded-t-sheet bg-raised p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-modal outline-none",
  "lg:inset-x-4 lg:top-1/2 lg:bottom-auto lg:mx-auto lg:max-w-lg lg:-translate-y-1/2 lg:rounded-container lg:pb-6",
  "motion-safe:transition-[opacity,translate] motion-safe:duration-(--duration-moderate) motion-safe:ease-(--ease-enter)",
  "data-starting-style:translate-y-2 data-starting-style:opacity-0 data-ending-style:opacity-0",
].join(" ");

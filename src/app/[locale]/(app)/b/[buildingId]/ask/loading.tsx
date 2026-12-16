/**
 * Loading a conversation (04-screens § 4): the question block on the
 * right, three text lines and two source rows, at the answer's width.
 * It sits above `[[...conversationId]]`, so it shows when Ask is entered
 * but not when one conversation replaces another (a new conversation's
 * first answer navigates to its URL): that keeps the current view on
 * screen until the next one is ready instead of flashing the skeleton.
 */
export default function AskLoading() {
  return (
    <div
      className="mx-auto flex w-full max-w-(--container-reading) flex-col gap-3 pt-16"
      aria-hidden
    >
      <div className="skeleton skeleton-delay ml-auto h-11 w-2/3" />
      <div className="skeleton skeleton-delay mt-4 h-6 w-full" />
      <div className="skeleton skeleton-delay h-5 w-11/12" />
      <div className="skeleton skeleton-delay h-5 w-4/5" />
      <div className="skeleton skeleton-delay mt-6 h-14 w-full" />
      <div className="skeleton skeleton-delay h-14 w-full" />
    </div>
  );
}

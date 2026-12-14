/**
 * Loading (04-screens § 11, C§16): the title and tabs, four list rows and,
 * for a thread, its header, three lines and the composer, in the final
 * layout so nothing shifts. Shown only after 300 ms.
 */
export function InboxSkeleton({ thread }: { thread: boolean }) {
  return (
    <div className="skeleton-delay flex flex-col gap-4" aria-hidden>
      <div className="skeleton h-8 w-40" />
      <div className="skeleton h-10 w-64" />
      <div className="lg:grid lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] lg:gap-8">
        <div className={`flex flex-col gap-3 ${thread ? "max-lg:hidden" : ""}`}>
          <div className="flex gap-2">
            <div className="skeleton h-8 w-28" />
            <div className="skeleton h-8 w-28" />
            <div className="skeleton h-8 w-24" />
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-1.5 py-3">
              <div className="skeleton h-3 w-1/2" />
              <div className="skeleton h-4 w-4/5" />
              <div className="skeleton h-3 w-3/5" />
            </div>
          ))}
        </div>
        <div className={thread ? "flex flex-col gap-4" : "max-lg:hidden"}>
          {thread ? (
            <>
              <div className="skeleton h-7 w-3/4" />
              <div className="skeleton h-3 w-1/3" />
              <div className="skeleton h-4 w-full" />
              <div className="skeleton h-4 w-full" />
              <div className="skeleton h-4 w-2/3" />
              <div className="skeleton mt-4 h-40 w-full" />
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

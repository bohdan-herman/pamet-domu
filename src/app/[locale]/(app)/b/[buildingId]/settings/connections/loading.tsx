/**
 * Loading (04-screens § 15, C§16): two connection rows and the how-to
 * block in the final layout, shown only after 300 ms.
 */
export default function Loading() {
  return (
    <div className="skeleton-delay flex max-w-content flex-col gap-10" aria-hidden>
      <div className="flex flex-col gap-3">
        <div className="skeleton h-6 w-48" />
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-1.5 py-4">
            <div className="skeleton h-4 w-1/2" />
            <div className="skeleton h-3 w-2/3" />
            <div className="skeleton h-3 w-1/3" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3">
        <div className="skeleton h-6 w-56" />
        <div className="skeleton h-4 w-3/4" />
        <div className="skeleton h-9 w-80" />
      </div>
    </div>
  );
}

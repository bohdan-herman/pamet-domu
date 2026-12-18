// The review queue and a document's fields load as six skeleton rows
// (04-screens § 8 "Loading"), after 300 ms only (C§16).
export default function Loading() {
  return (
    <div aria-hidden className="skeleton-delay flex max-w-reading flex-col gap-5">
      <div className="skeleton h-8 w-48" />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-1.5 py-2">
            <div className="skeleton h-4 w-3/4" />
            <div className="skeleton h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

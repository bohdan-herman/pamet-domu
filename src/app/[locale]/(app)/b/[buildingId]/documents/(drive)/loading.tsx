// Route-level loading for the drive (04-screens § 6 "Loading"): the header
// and filter rows stay, the rows are skeletons, after 300 ms only (C§16).
// In the (drive) group, so the document page's not-found keeps its 404.
export default function Loading() {
  return (
    <div aria-hidden className="skeleton-delay flex max-w-content flex-col gap-5">
      <div className="skeleton h-8 w-40" />
      <div className="skeleton h-9 w-full" />
      <div className="flex gap-2">
        <div className="skeleton h-9 w-28" />
        <div className="skeleton h-9 w-24" />
        <div className="skeleton h-9 w-32" />
      </div>
      <div className="skeleton h-4 w-48" />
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

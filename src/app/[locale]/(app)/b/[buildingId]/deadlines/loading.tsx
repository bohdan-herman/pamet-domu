// Deadlines load as their section heading and five rows (04-screens § 10).
export default function Loading() {
  return (
    <div aria-hidden className="skeleton-delay flex max-w-reading flex-col gap-5">
      <div className="skeleton h-8 w-40" />
      <div className="skeleton h-4 w-24" />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 py-2">
            <div className="skeleton size-2.5 rounded-full" />
            <div className="skeleton h-4 flex-1" />
            <div className="skeleton h-8 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

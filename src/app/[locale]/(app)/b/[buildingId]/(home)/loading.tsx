// Route-level loading: the page's layout as a skeleton, shown only after
// 300 ms so fast loads show nothing (04-screens § 3: tile, ask box, four
// deadline rows, two decision rows; C§16).
// It lives in the (home) group so the settings pages stay outside its
// Suspense boundary and their not-found answers keep the 404 status.
export default function Loading() {
  return (
    <div aria-hidden className="skeleton-delay flex max-w-reading flex-col gap-6">
      <div className="skeleton h-8 w-2/3" />
      <div className="skeleton h-16 w-full" />
      <div className="flex flex-col gap-3">
        <div className="skeleton h-9 w-full" />
        <div className="flex gap-2">
          <div className="skeleton h-8 w-32" />
          <div className="skeleton h-8 w-28" />
          <div className="skeleton h-8 w-24" />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-10 w-5/6" />
      </div>
      <div className="flex flex-col gap-3">
        <div className="skeleton h-12 w-full" />
        <div className="skeleton h-12 w-4/5" />
      </div>
    </div>
  );
}

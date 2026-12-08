// Route-level loading: the page's layout as a skeleton, shown only after
// 300 ms so fast loads show nothing (04-screens, global rules; C§16).
// It lives in the (home) group so the settings pages stay outside its
// Suspense boundary and their not-found answers keep the 404 status.
export default function Loading() {
  return (
    <div aria-hidden className="skeleton-delay flex max-w-reading flex-col gap-6">
      <div className="skeleton h-8 w-2/3" />
      <div className="skeleton h-6 w-full" />
      <div className="flex flex-col gap-3">
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-10 w-5/6" />
      </div>
    </div>
  );
}

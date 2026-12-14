import { InboxSkeleton } from "@/features/inbox/components/inbox-skeleton";

export default function Loading() {
  return <InboxSkeleton thread={false} />;
}

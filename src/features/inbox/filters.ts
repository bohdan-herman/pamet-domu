import type { RequestFilters } from "@/server/dal/requests";
import type { InboxSearch } from "./schemas";

/**
 * The inbox's filters from the URL. The board starts on open requests (its
 * work queue), an owner on all of hers (04-screens § 11); `all` lifts the
 * status filter.
 */
export function filtersOf(role: "board" | "owner", search: InboxSearch): RequestFilters {
  const status = search.status ?? (role === "board" ? "open" : "all");
  return { status: status === "all" ? null : status, category: search.category ?? null };
}

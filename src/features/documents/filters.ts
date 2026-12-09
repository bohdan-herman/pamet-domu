import type { DriveFilters } from "@/server/dal/documents";
import type { DriveSearch } from "./schemas";

/** Drive search params → DAL filters; owners never filter by audience or status. */
export function driveFilters(search: DriveSearch, board: boolean): DriveFilters {
  return {
    q: search.q || undefined,
    docType: search.type,
    year: search.year,
    visibility: board ? search.vis : undefined,
    review: board && search.review === "1",
  };
}

"use client";

import { ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { lazy } from "react";
import { OnDemand } from "@/components/ui/on-demand";
import type { RequestCategory } from "@/lib/inbox";
import { fill, type InboxLabels } from "../labels";

export interface CategoryFilterProps {
  current: RequestCategory | null;
  /** The list URL with this category (null clears it). */
  hrefFor: Record<RequestCategory | "none", string>;
  labels: InboxLabels;
}

const load = () => import("./category-menu-popup");
const CategoryMenu = lazy(() => load().then((m) => ({ default: m.CategoryMenu })));

/**
 * The "Kategorie" chip (C§7): a menu of links (the filter lives in the
 * URL); when a category is active the chip shows it with "×" to clear.
 * The menu loads on first use (on-demand.tsx).
 */
export function CategoryFilter({ current, hrefFor, labels }: CategoryFilterProps) {
  if (current) {
    return (
      <Link
        href={hrefFor.none}
        className="chip"
        aria-current="true"
        aria-label={fill(labels.filters.remove, { name: labels.category[current] })}
      >
        {labels.category[current]}
        <X aria-hidden strokeWidth={1.75} />
      </Link>
    );
  }
  return (
    <OnDemand
      preload={load}
      overlay={<CategoryMenu hrefFor={hrefFor} labels={labels} />}
      trigger={(trigger) => (
        <button
          type="button"
          className="chip"
          aria-haspopup="menu"
          aria-expanded={false}
          {...trigger}
        >
          {labels.filters.category}
          <ChevronDown aria-hidden strokeWidth={1.75} />
        </button>
      )}
    />
  );
}

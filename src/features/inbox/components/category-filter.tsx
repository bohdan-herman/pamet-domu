"use client";

import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { menuItemClass, menuPopupClass } from "@/components/ui/overlay";
import { REQUEST_CATEGORIES, type RequestCategory } from "@/lib/inbox";
import { fill, type InboxLabels } from "../labels";

/**
 * The "Kategorie" chip (C§7): a menu of links (the filter lives in the
 * URL); when a category is active the chip shows it with "×" to clear.
 */
export function CategoryFilter({
  current,
  hrefFor,
  labels,
}: {
  current: RequestCategory | null;
  /** The list URL with this category (null clears it). */
  hrefFor: Record<RequestCategory | "none", string>;
  labels: InboxLabels;
}) {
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
    <Menu.Root>
      <Menu.Trigger className="chip">
        {labels.filters.category}
        <ChevronDown aria-hidden strokeWidth={1.75} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="start" className="z-(--z-overlay)">
          <Menu.Popup className={menuPopupClass}>
            {REQUEST_CATEGORIES.map((category) => (
              <Menu.LinkItem
                key={category}
                className={menuItemClass}
                render={<Link href={hrefFor[category]} />}
              >
                <Check aria-hidden className="mr-2 size-4 opacity-0" strokeWidth={1.75} />
                {labels.category[category]}
              </Menu.LinkItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

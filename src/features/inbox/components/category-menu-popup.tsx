"use client";

import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { menuItemClass, menuPopupClass } from "@/components/ui/overlay";
import { REQUEST_CATEGORIES } from "@/lib/inbox";
import type { CategoryFilterProps } from "./category-filter";

/** The "Kategorie" menu of links, loaded on first use, open. */
export function CategoryMenu({ hrefFor, labels }: Omit<CategoryFilterProps, "current">) {
  const triggerId = useId();
  return (
    <Menu.Root defaultOpen defaultTriggerId={triggerId}>
      <Menu.Trigger id={triggerId} className="chip">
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

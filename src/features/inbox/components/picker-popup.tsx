"use client";

import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { useRef } from "react";
import { menuItemClass, menuPopupClass } from "@/components/ui/overlay";
import { usePressOnMount } from "@/components/ui/on-demand";
import type { PickerProps } from "./request-controls";

/** The Base UI menu of a thread-header picker, loaded on first use, open. */
export function PickerPopup<T extends string>({
  label,
  value,
  dot,
  options,
  onChange,
}: PickerProps<T>) {
  const trigger = useRef<HTMLButtonElement>(null);
  usePressOnMount(trigger);
  const text = options.find((o) => o.value === value)?.text ?? value;
  return (
    <Menu.Root>
      <Menu.Trigger
        ref={trigger}
        className="btn btn-secondary btn-sm"
        aria-label={`${label}: ${text}`}
      >
        {dot ? <span aria-hidden className={`size-2 rounded-full ${dot}`} /> : null}
        {text}
        <ChevronDown aria-hidden strokeWidth={1.75} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="end" className="z-(--z-overlay)">
          <Menu.Popup className={menuPopupClass} aria-label={label}>
            <Menu.RadioGroup value={value} onValueChange={(next: T) => onChange(next)}>
              {options.map((option) => (
                <Menu.RadioItem key={option.value} value={option.value} className={menuItemClass}>
                  <Menu.RadioItemIndicator
                    keepMounted
                    className="mr-2 flex size-4 items-center data-unchecked:invisible"
                  >
                    <Check aria-hidden className="size-4" strokeWidth={1.75} />
                  </Menu.RadioItemIndicator>
                  {option.text}
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

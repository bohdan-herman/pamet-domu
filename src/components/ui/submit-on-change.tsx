"use client";

import { useEffect, useRef } from "react";

/**
 * Filters apply at once (C§7; design review M8, m-3): placed inside a GET
 * form, it submits the form when one of its selects or checkboxes changes.
 * Without JavaScript the form keeps its own submit button (in <noscript>).
 */
export function SubmitOnChange() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = marker.current?.closest("form");
    if (!form) return;
    const onChange = (event: Event) => {
      const target = event.target;
      if (
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLInputElement && target.type === "checkbox")
      ) {
        form.requestSubmit();
      }
    };
    form.addEventListener("change", onChange);
    return () => form.removeEventListener("change", onChange);
  }, []);
  return <span ref={marker} hidden />;
}

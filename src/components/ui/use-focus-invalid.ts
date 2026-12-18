"use client";

import { useEffect, type RefObject } from "react";

/**
 * After a submission comes back with errors, focus the first invalid field
 * (C§2; design review M1, m-1). Runs once per returned state.
 */
export function useFocusFirstInvalid(
  form: RefObject<HTMLFormElement | null>,
  state: { status: string },
) {
  useEffect(() => {
    if (state.status !== "error") return;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [form, state]);
}

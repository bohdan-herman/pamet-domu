"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/routing";

/** The same page in the other language, query kept (design review M1, m-9). */
export function LocaleSwitch({
  to,
  className,
  children,
}: {
  to: Locale;
  className: string;
  children: ReactNode;
}) {
  const path = usePathname().replace(/^\/(cs|en)(?=\/|$)/, `/${to}`);
  const query = useSearchParams().toString();
  return (
    <Link className={className} href={query ? `${path}?${query}` : path} hrefLang={to} lang={to}>
      {children}
    </Link>
  );
}

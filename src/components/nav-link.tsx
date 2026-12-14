"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** A navigation link that marks itself aria-current="page" (C§19). */
export function NavLink({
  href,
  exact = false,
  also = [],
  className,
  children,
}: {
  href: string;
  exact?: boolean;
  /** Other sections this item stands for (the phone "Více" tab). */
  also?: string[];
  className: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  const current = exact ? pathname === href : under(href) || also.some(under);
  return (
    <Link href={href} className={className} aria-current={current ? "page" : undefined}>
      {children}
    </Link>
  );
}

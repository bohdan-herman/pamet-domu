"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** "Přihlásit se" in the header, except on the sign-in page itself (C§1 text links). */
export function SignInLink({
  locale,
  className,
  children,
}: {
  locale: string;
  className: string;
  children: ReactNode;
}) {
  const href = `/${locale}/sign-in`;
  if (usePathname() === href) return null;
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

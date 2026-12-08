import { getTranslations } from "next-intl/server";
import Link from "next/link";

// One page for "missing" and "not allowed": no existence leak (04-screens § 17).
export default async function NotFound() {
  const t = await getTranslations("System");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-reading flex-col justify-center px-4 py-16">
      <h1 className="text-heading font-semibold">{t("notFoundTitle")}</h1>
      <p className="mt-2 text-ink-muted">{t("notFoundBody")}</p>
      <p className="mt-6">
        <Link className="inline-flex min-h-(--tap-min) items-center text-accent-ink" href="/">
          {t("notFoundAction")}
        </Link>
      </p>
    </main>
  );
}

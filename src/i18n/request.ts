import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { notFound } from "next/navigation";
import * as rootParams from "next/root-params";
import { routing } from "./routing";

// No proxy.ts (ADR 0001): the locale comes from the [locale] root segment.
export default getRequestConfig(async ({ locale }) => {
  const requested = locale ?? (await rootParams.locale());
  if (!hasLocale(routing.locales, requested)) notFound();

  const [app, system] = await Promise.all([
    import(`./messages/${requested}/app.json`),
    import(`./messages/${requested}/system.json`),
  ]);
  return { locale: requested, messages: { ...app.default, System: system.default } };
});

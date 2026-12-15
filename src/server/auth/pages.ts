import "server-only";
import { notFound, redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import {
  AccessError,
  DemoExpiredError,
  requireBoard,
  requireMember,
  requireUser,
  type BoardViewer,
  type MemberViewer,
} from "./guards";
import type { SessionUser } from "./session";

/**
 * Guards for pages: signed out → the sign-in page (and back afterwards);
 * not a member or not allowed → the not-found page, so nothing leaks; an
 * expired demo copy → the page that offers a new one (its members only).
 * Authorization itself happens in the guards and again in Postgres; this
 * only chooses what the page shows instead.
 */
async function onPage<T>(locale: Locale, here: string, guard: () => Promise<T>): Promise<T> {
  try {
    return await guard();
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    if (error.code === "unauthenticated") {
      redirect(`/${locale}/sign-in?next=${encodeURIComponent(here)}`);
    }
    if (error instanceof DemoExpiredError) redirect(`/${locale}/demo/expired`);
    notFound();
  }
}

export const userOnPage = (locale: Locale, here: string): Promise<SessionUser> =>
  onPage(locale, here, requireUser);

export const memberOnPage = (
  locale: Locale,
  buildingId: string,
  here: string,
): Promise<MemberViewer> => onPage(locale, here, () => requireMember(buildingId));

export const boardOnPage = (
  locale: Locale,
  buildingId: string,
  here: string,
): Promise<BoardViewer> => onPage(locale, here, () => requireBoard(buildingId));

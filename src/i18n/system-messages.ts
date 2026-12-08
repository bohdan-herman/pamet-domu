import cs from "./messages/cs/system.json";
import en from "./messages/en/system.json";
import type { Locale } from "./routing";

/**
 * The few strings client-side system pages need (the error boundary). Kept in
 * their own files so client bundles get them without the next-intl runtime;
 * every other client string is translated on the server and passed as props.
 */
export const systemMessages: Record<Locale, typeof cs> = { cs, en };

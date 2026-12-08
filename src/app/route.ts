import { negotiateLocale } from "@/i18n/negotiate";

// `/` → `/cs` or `/en` by Accept-Language, without a proxy (ADR 0001).
export function GET(request: Request): Response {
  const locale = negotiateLocale(request.headers.get("accept-language"));
  return new Response(null, {
    status: 307,
    headers: {
      Location: `/${locale}`,
      Vary: "Accept-Language",
      "Cache-Control": "private, no-store",
    },
  });
}

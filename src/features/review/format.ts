import "server-only";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { isFieldKey, specOf, type FieldKey, type FieldValue } from "@/lib/extraction";
import { formatDay, formatMoney, formatPercent } from "@/lib/format";

/**
 * Display text of extracted values and their labels (Extraction messages),
 * shared by the review screen and the registers.
 */
export async function extractionText(locale: Locale) {
  const t = await getTranslations({ locale, namespace: "Extraction" });
  const integer = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-GB");

  const label = (key: FieldKey) => t(`fields.${key}`);
  const enumLabel = (key: FieldKey, value: string): string => {
    const group =
      key === "resolution.topic"
        ? "topic"
        : key === "resolution.outcome"
          ? "outcome"
          : key === "inspection.equipment"
            ? "equipment"
            : key === "inspection.result"
              ? "result"
              : "pricePeriod";
    return t(`${group}.${value}`);
  };

  const value = (key: FieldKey, v: FieldValue): string => {
    if (v === null) return "–";
    const kind = specOf(key).kind;
    if (kind === "date" && typeof v === "string") return formatDay(locale, v);
    if (kind === "money" && typeof v === "number") return formatMoney(locale, v);
    if (kind === "share" && typeof v === "number") return formatPercent(locale, v);
    if (kind === "integer" && typeof v === "number")
      return integer.format(v).replace(/[ \u202f]/g, "\u00a0");
    if (kind === "period" && typeof v === "object") return t(`period.${v.unit}`, { n: v.amount });
    if (kind === "boolean" && typeof v === "boolean") return v ? t("yes") : t("no");
    if (kind === "enum" && typeof v === "string") return enumLabel(key, v);
    return String(v);
  };

  /** "Usnesení č. 3", "Závada 2", "Smlouva". */
  const entity = (entityKey: string): string => {
    const [type, rest = ""] = entityKey.split(":");
    const id = rest.split("#")[0] ?? "";
    if (type === "resolution") return t("entity.resolution", { number: id });
    if (type === "defect") return t("entity.defect", { n: id });
    if (type === "meeting" || type === "contract" || type === "inspection") {
      return t(`entity.${type}`);
    }
    return entityKey;
  };

  return { t, label, value, entity, enumLabel, isFieldKey };
}

"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { keepValues, type FormState } from "@/lib/form-state";
import { requireBoard } from "@/server/auth/guards";
import { addUnits } from "@/server/dal/units";
import { failure, guarded, localeOf } from "@/features/shared/action";
import { parseUnitLines } from "./parse";

const AddUnitsInput = z.object({ buildingId: z.uuid(), lines: z.string().max(40_000) });

const SHOWN_PROBLEMS = 10;

const PROBLEM_KEY = {
  format: "lineFormat",
  label: "lineLabel",
  floor: "lineFloor",
  share: "lineShare",
  duplicate: "lineDuplicate",
} as const;

export async function addUnitsAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const values = keepValues(formData, ["lines"]);
  const input = AddUnitsInput.safeParse(Object.fromEntries(formData));
  if (!input.success) return failure(locale, "invalid", { values });
  const t = await getTranslations({ locale, namespace: "Units" });

  const parsed = parseUnitLines(input.data.lines);
  if (!parsed.ok) {
    // One problem per line of the message; the form lists them (review M1, m-5).
    const message =
      "empty" in parsed
        ? t("empty")
        : "tooMany" in parsed
          ? t("tooMany")
          : [
              ...parsed.problems
                .slice(0, SHOWN_PROBLEMS)
                .map((p) => t(PROBLEM_KEY[p.problem], { line: p.line, label: p.label ?? "" })),
              ...(parsed.problems.length > SHOWN_PROBLEMS
                ? [t("moreLines", { count: parsed.problems.length - SHOWN_PROBLEMS })]
                : []),
            ].join("\n");
    return failure(locale, "invalid", { message, fields: { lines: message }, values });
  }

  return guarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await addUnits(board, parsed.units);
    if (!result.ok) {
      const message =
        result.existing.length > 0
          ? t("exists", { labels: result.existing.join(", ") })
          : t("existsUnknown");
      return failure(locale, "conflict", { message, fields: { lines: message }, values });
    }
    revalidatePath(`/${locale}/b/${board.buildingId}`, "layout");
    return { status: "success" as const, message: t("added", { count: result.added }) };
  });
}

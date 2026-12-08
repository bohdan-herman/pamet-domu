"use server";

import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { keepValues, type FormState } from "@/lib/form-state";
import { requireUser } from "@/server/auth/guards";
import { createBuilding } from "@/server/dal/buildings";
import { failure, fieldErrors, guarded, localeOf } from "@/features/shared/action";
import { CreateBuildingInput } from "./schemas";

const FIELDS = ["name", "street", "city", "postalCode"] as const;

export async function createBuildingAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const values = keepValues(formData, FIELDS);
  const input = CreateBuildingInput.safeParse(Object.fromEntries(formData));
  if (!input.success) {
    const t = await getTranslations({ locale, namespace: "Errors" });
    return failure(locale, "invalid", {
      values,
      fields: fieldErrors(input.error, {
        name: t("buildingName"),
        street: t("tooLong"),
        city: t("tooLong"),
        postalCode: t("postalCode"),
      }),
    });
  }
  const result = await guarded(locale, async () => createBuilding(await requireUser(), input.data));
  if (typeof result !== "string") return { ...result, values };
  redirect(`/${locale}/b/${result}`);
}

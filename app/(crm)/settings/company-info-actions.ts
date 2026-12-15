"use server";

import { revalidatePath } from "next/cache";
import { parseRate } from "@/lib/money";
import { message, type FormResult } from "@/lib/server/form";
import { ValidationError } from "@/lib/services/actor";
import { saveCompanyInfo } from "@/lib/services/company-info";
import { requireOffice } from "@/lib/session";

export async function saveCompanyInfoAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const s = (k: string) => String(fd.get(k) ?? "");
  try {
    const tax = s("tax").trim() ? parseRate(s("tax")) : 0;
    if (tax == null) throw new ValidationError("The tax rate should be a percent, like 6.75");
    await saveCompanyInfo(user, companyId, {
      name: s("name"),
      shortName: s("shortName"),
      legalName: s("legalName"),
      color: s("color") || undefined,
      businessType: s("businessType"),
      licenseNumber: s("licenseNumber"),
      phone: s("phone"),
      quoteTaxBps: tax,
      taxRegNumber: s("taxRegNumber"),
      showTaxReg: fd.get("showTaxReg") != null,
      address: s("address"),
      billingSame: fd.get("billingSame") != null,
      billingName: s("billingName"),
      billingAddress: s("billingAddress"),
    });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/", "layout");
  return { ok: "Saved" };
}

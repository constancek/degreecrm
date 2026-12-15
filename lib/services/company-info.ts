// Settings -> Company for Bulldog (DripJobs "Company Information"): who the company is, its license and tax numbers, and where
// it is and gets paid. The sales tax rate is the same one new proposals start with (Settings -> Proposals).

import { z } from "zod";
import { db } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { ForbiddenError, ValidationError, isOwner, type Actor } from "./actor";

export const BUSINESS_TYPES = ["General Contractor", "Remodeling", "Kitchen and Bath", "Painting", "Flooring", "Roofing", "Carpentry", "Handyman", "Landscaping", "Other"] as const;

/** An address as typed: up to five trimmed lines. */
const lines = z.string().transform((v) => v.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).join("\n").slice(0, 300));
const text = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters`);

/** WCAG contrast of white text on this colour (1 to 21). */
function whiteContrast(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

const input = z.object({
  name: text(100).min(1, "Enter the company name"),
  shortName: text(20).min(1, "Enter a short name"),
  legalName: text(150),
  /** Accent colour: white text sits on it on proposals, so it can't be too light. Left out = unchanged. */
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour")
    .refine((c) => whiteContrast(c) >= 3, "That colour is too light: white text on it would be hard to read")
    .optional(),
  businessType: text(60),
  licenseNumber: text(60),
  phone: z.string().transform((v, ctx) => {
    if (!v.trim()) return "";
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "That phone number doesn't look right" });
    return p ?? "";
  }),
  quoteTaxBps: z.number().int().min(0, "The tax rate can't be negative").max(10_000, "The tax rate can't be over 100%"),
  taxRegNumber: text(60),
  showTaxReg: z.boolean(),
  address: lines,
  billingSame: z.boolean(),
  billingName: text(150),
  billingAddress: lines,
});
export type CompanyInfoInput = z.input<typeof input>;

export async function saveCompanyInfo(actor: Actor, companyId: string, raw: CompanyInfoInput) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change settings");
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { kind: true } });
  if (company.kind !== "remodel") throw new ValidationError("This page is for Bulldog");
  const { billingSame, ...v } = input.parse(raw);
  if (v.showTaxReg && !v.taxRegNumber) throw new ValidationError("Enter the tax registration number to show it on invoices");
  if (!billingSame && !v.billingAddress) throw new ValidationError("Enter the billing address, or tick that it's the same");
  const clash = await db.company.findFirst({ where: { id: { not: companyId }, shortName: { equals: v.shortName, mode: "insensitive" } } });
  if (clash) throw new ValidationError("The other company already uses that short name");
  await db.company.update({ where: { id: companyId }, data: { ...v, ...(billingSame ? { billingName: "", billingAddress: "" } : {}) } });
}

/** Where a check goes: the billing name and address, else the company's own. Null = no address on file. */
export function remitTo(c: { name: string; legalName: string; address: string; billingName: string; billingAddress: string }) {
  const address = c.billingAddress || c.address;
  return address ? { name: c.billingName || c.legalName || c.name, address } : null;
}

// "Write with AI" in the line item dialogs: a suggestion the office reads before using. Nothing is saved here.

import { z } from "zod";
import { describeLineItem } from "@/lib/integrations/claude-text";
import { ValidationError, type Actor } from "./actor";
import { requireCompany } from "./companies";

const input = z.object({
  name: z.string().trim().max(200),
  notes: z.string().trim().min(3, "Write a few words about the work first").max(4000, "Keep the notes under 4,000 characters"),
});

export async function writeLineItem(actor: Actor, companyId: string, raw: z.input<typeof input>) {
  requireCompany(actor, companyId);
  const { name, notes } = input.parse(raw);
  const out = await describeLineItem(name, notes).catch((e) => {
    console.error("[line item writer]", e);
    return null;
  });
  if (!out) throw new ValidationError("The description couldn't be written just now. Try again, or type it yourself.");
  return { name: out.name.trim().slice(0, 200), description: out.description.trim().slice(0, 20_000) };
}

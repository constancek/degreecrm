// The businesses in this CRM (Degree = service, Bulldog = remodel) and who can work in each.
// `getCompany()` in company.ts is something else: Degree's customer-facing profile (logo, phone, deposit rule).

import { db, type Tx } from "@/lib/db";
import { ForbiddenError, canWorkIn, type Actor } from "./actor";

export async function listCompanies(actor: Actor) {
  const all = await db.company.findMany({ orderBy: { createdAt: "asc" } });
  // Same createdAt for the two seeded rows: service company first.
  return all.filter((c) => canWorkIn(actor, c.id)).sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "service" ? -1 : 1));
}
export type CompanyRow = Awaited<ReturnType<typeof listCompanies>>[number];

export function requireCompany(actor: Actor, companyId: string) {
  if (!canWorkIn(actor, companyId)) throw new ForbiddenError("You don't have access to that company");
}

/** Hands out the next number in a sequence. One statement, so two people saving at once never get the same one. */
export async function nextNumber(tx: Tx, key: string, start = 1001): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("key", "value") VALUES (${key}, ${start})
    ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1
    RETURNING "value"`;
  return rows[0]!.value;
}

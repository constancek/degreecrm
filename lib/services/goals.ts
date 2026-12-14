// Monthly goals (owner): money collected and work sold, per company, against what the records say. Nothing is stored
// but the two targets; the progress is worked out from the records each time, like the reports.

import { z } from "zod";
import { db } from "@/lib/db";
import { ForbiddenError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";
import { addDaysYmd, easternMidnight } from "./dispatch";
import { moneyIn } from "./reports";

const goalCents = z.number().int().min(0, "Goals can't be negative").max(2_000_000_000, "That goal is too large").nullable();

function ownerOnly(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  if (!isOwner(actor)) throw new ForbiddenError("Goals are for the owner");
}

/** 0 or blank clears a goal. */
export async function saveGoals(actor: Actor, companyId: string, raw: { collectedCents: number | null; soldCents: number | null }) {
  ownerOnly(actor, companyId);
  const collected = goalCents.parse(raw.collectedCents) || null;
  const sold = goalCents.parse(raw.soldCents) || null;
  await db.company.update({ where: { id: companyId }, data: { goalCollectedCents: collected, goalSoldCents: sold } });
}

const sum = <T>(rows: T[], pick: (r: T) => number) => rows.reduce((s, r) => s + pick(r), 0);
export const monthOf = (ymd: string) => ymd.slice(0, 7);
function monthDays(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Work sold in the month. Degree: estimates signed (the chosen package, before tax, as in the sales report).
 * Bulldog: proposals and change orders the customer accepted (their accepted totals).
 */
async function soldIn(companyId: string, kind: "service" | "remodel", from: string, to: string) {
  const at = { gte: easternMidnight(from), lt: easternMidnight(addDaysYmd(to, 1)) };
  if (kind === "service") {
    const signed = await db.proposal.findMany({ where: { signedAt: at }, select: { signedOptionId: true, options: { select: { id: true, subtotalCents: true } } } });
    return sum(signed, (p) => p.options.find((o) => o.id === p.signedOptionId)?.subtotalCents ?? 0);
  }
  const [quotes, changes] = await Promise.all([
    db.quote.findMany({ where: { companyId, acceptedAt: at }, select: { acceptedTotalCents: true } }),
    db.changeOrder.findMany({ where: { companyId, acceptedAt: at }, select: { acceptedTotalCents: true } }),
  ]);
  return sum([...quotes, ...changes], (r) => r.acceptedTotalCents ?? 0);
}

async function monthFigures(actor: Actor, company: { id: string; kind: "service" | "remodel" }, month: string, today: string) {
  const from = `${month}-01`;
  const last = `${month}-${String(monthDays(month)).padStart(2, "0")}`;
  const to = last < today ? last : today;
  if (from > today) return { month, collectedCents: 0, soldCents: 0 };
  const [ins, soldCents] = await Promise.all([moneyIn(actor, company.id, { from, to }), soldIn(company.id, company.kind, from, to)]);
  return { month, collectedCents: sum(ins, (r) => r.amountCents), soldCents };
}

/** This month so far against the goals, with where the month should be by today if it kept an even pace. */
export async function goalProgress(actor: Actor, companyId: string, today: string) {
  ownerOnly(actor, companyId);
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  const month = monthOf(today);
  const days = monthDays(month);
  const day = Number(today.slice(8, 10));
  const f = await monthFigures(actor, company, month, today);
  const line = (doneCents: number, goal: number | null) => ({
    doneCents,
    goalCents: goal,
    percent: goal ? Math.round((doneCents / goal) * 100) : null,
    /** Where an even pace would be today. */
    paceCents: goal ? Math.round((goal * day) / days) : null,
  });
  return { month, daysLeft: days - day, collected: line(f.collectedCents, company.goalCollectedCents), sold: line(f.soldCents, company.goalSoldCents) };
}

/** The last `count` months (this one first, so far), for the reports page. */
export async function goalHistory(actor: Actor, companyId: string, today: string, count = 6) {
  ownerOnly(actor, companyId);
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  const months = Array.from({ length: count }, (_, i) => shiftMonth(monthOf(today), -i));
  const rows = await Promise.all(months.map((m) => monthFigures(actor, company, m, today)));
  return { goals: { collectedCents: company.goalCollectedCents, soldCents: company.goalSoldCents }, rows };
}

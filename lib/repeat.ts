// Repeating dates (pure, client-safe): schedule items and recurring service use the same rules.
// Dates are "YYYY-MM-DD" day strings with no time zone; the arithmetic runs at noon UTC so it never slips a day.

import { addMonths } from "./ymd";

export { addMonths };

export const REPEAT_RULES = ["daily", "weekdays", "weekly", "every2weeks", "monthly", "every3months", "every6months", "yearly"] as const;
export type RepeatRule = (typeof REPEAT_RULES)[number];
export const REPEAT_LABEL: Record<RepeatRule, string> = {
  daily: "Every day",
  weekdays: "Every weekday (Mon to Fri)",
  weekly: "Every week",
  every2weeks: "Every 2 weeks",
  monthly: "Every month",
  every3months: "Every 3 months",
  every6months: "Every 6 months",
  yearly: "Every year",
};

const toDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`);
const toYmd = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(ymd: string, n: number) {
  const d = toDate(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return toYmd(d);
}

export const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);

/**
 * The dates a repeat falls on: `start` first (moved to Monday if the rule is weekdays and it's a weekend), then every step
 * up to and including `until`, at most `max` dates. Monthly steps count from `start` so the 31st stays the 31st where it can.
 */
export function repeatDates(start: string, rule: RepeatRule, until: string, max = 100): string[] {
  const out: string[] = [];
  const months: Partial<Record<RepeatRule, number>> = { monthly: 1, every3months: 3, every6months: 6, yearly: 12 };
  const days: Partial<Record<RepeatRule, number>> = { daily: 1, weekly: 7, every2weeks: 14 };
  for (let i = 0, d = start; d <= until && out.length < max; i++) {
    if (rule === "weekdays") {
      const dow = toDate(d).getUTCDay();
      if (dow !== 0 && dow !== 6) out.push(d);
      d = addDays(d, 1);
      continue;
    }
    out.push(d);
    d = months[rule] ? addMonths(start, months[rule]! * (i + 1)) : addDays(start, days[rule]! * (i + 1));
  }
  return out;
}

// Bulldog's recurring jobs (DripJobs "Type: One Time / Recurring", "Service Frequency", "First Service"). Pure (client-safe).

import { addDays } from "./repeat";
import { addMonths } from "./ymd";

/** DripJobs' frequencies, in its order. */
export const JOB_FREQUENCIES = [
  { key: "weekly", label: "Weekly", days: 7 },
  { key: "every10days", label: "Every 10 days", days: 10 },
  { key: "biweekly", label: "Bi-weekly", days: 14 },
  { key: "monthly", label: "Monthly", months: 1 },
  { key: "every3weeks", label: "Every 3 weeks", days: 21 },
  { key: "every6weeks", label: "Every 6 weeks", days: 42 },
  { key: "every8weeks", label: "Every 8 weeks", days: 56 },
  { key: "quarterly", label: "Quarterly", months: 3 },
  { key: "annually", label: "Annually", months: 12 },
] as const satisfies readonly { key: string; label: string; days?: number; months?: number }[];
export type JobFrequency = (typeof JOB_FREQUENCIES)[number]["key"];
export const JOB_FREQUENCY_KEYS = JOB_FREQUENCIES.map((f) => f.key) as [JobFrequency, ...JobFrequency[]];
export const jobFrequencyLabel = (k: string) => JOB_FREQUENCIES.find((f) => f.key === k)?.label ?? k;

/** Service number `n` (0 = the first). Counted from the first service, so the 31st stays the 31st where a month has one. */
export function serviceDate(first: string, frequency: string, n: number): string {
  const f = JOB_FREQUENCIES.find((x) => x.key === frequency);
  if (!f) throw new Error(`Unknown frequency ${frequency}`);
  return "months" in f ? addMonths(first, f.months * n) : addDays(first, f.days * n);
}

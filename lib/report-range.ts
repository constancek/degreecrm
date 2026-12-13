// The date range a report covers. Both ends are included.
import { addMonths, isYmd } from "@/lib/ymd";

export type Range = { from: string; to: string; preset: PresetId | "custom" };
export type PresetId = "month" | "last_month" | "quarter" | "year" | "last_year";
export const PRESETS: { id: PresetId; label: string }[] = [
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "quarter", label: "This quarter" },
  { id: "year", label: "This year" },
  { id: "last_year", label: "Last year" },
];

const dayBefore = (ymd: string) => new Date(Date.parse(ymd) - 86_400_000).toISOString().slice(0, 10);

/** From ?range= or ?from=&to=; anything missing or wrong falls back to this month. */
export function reportRange(q: { range?: unknown; from?: unknown; to?: unknown }, today: string): Range {
  if (typeof q.from === "string" && typeof q.to === "string" && isYmd(q.from) && isYmd(q.to) && q.from <= q.to) return { from: q.from, to: q.to, preset: "custom" };
  const preset = PRESETS.find((p) => p.id === q.range)?.id ?? "month";
  const month = `${today.slice(0, 7)}-01`;
  const year = Number(today.slice(0, 4));
  const quarter = `${year}-${String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
  const span = (from: string, months: number) => ({ from, to: dayBefore(addMonths(from, months)), preset });
  if (preset === "last_month") return span(addMonths(month, -1), 1);
  if (preset === "quarter") return span(quarter, 3);
  if (preset === "year") return span(`${year}-01-01`, 12);
  if (preset === "last_year") return span(`${year - 1}-01-01`, 12);
  return span(month, 1);
}

import { requireUser } from "@/lib/session";
import { easternYmd } from "@/lib/services/dispatch";
import { timesheetCsv, weekStart } from "@/lib/services/time-clock";

export async function GET(req: Request) {
  const user = await requireUser();
  const url = new URL(req.url);
  const w = url.searchParams.get("week");
  const week = weekStart(w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : easternYmd(new Date()));
  const csv = await timesheetCsv(user, { week, userId: url.searchParams.get("user") });
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="timesheet-${week}.csv"` },
  });
}

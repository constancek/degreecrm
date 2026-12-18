import type { Metadata } from "next";
import Link from "next/link";
import { requireServiceOffice } from "@/lib/session";
import { listBoardLeads } from "@/lib/services/leads";
import { PipelineBoard, type BoardColumn, type BoardLead } from "./pipeline-board";
import { arrivalLabel, arrivalOf, clock, dateLabel, windowLabel } from "@/lib/booking";
import { boardVisitInfo } from "@/lib/services/visits";
import { formatCents } from "@/lib/money";
import { BOARD_VIEWS, STAGES, type BoardView } from "@/lib/stages";
import { hiddenStages } from "@/lib/services/pipeline-columns";
import { leadBoardColumns } from "@/lib/services/pipeline-stages";
import type { LeadStage } from "@/generated/prisma/enums";

const ymdEt = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
const FEE: Record<string, string> = { collected: "Fee collected", invoiced: "Fee invoiced", paid: "Fee paid" };

export const metadata: Metadata = { title: "Pipeline" };

function badges(i: Awaited<ReturnType<typeof boardVisitInfo>> extends Map<string, infer V> ? V | undefined : never) {
  const v = i?.visit;
  const a = v ? arrivalOf(v) : null;
  return {
    booked: v && a ? `${dateLabel(ymdEt(a.start))}, ${a.end ? arrivalLabel(a) : clock(a.start)}` : null,
    noTech: Boolean(v && !v.techId),
    late: v?.lateEta ? clock(v.lateEta) : null,
    fee: i?.fee?.feeStatus ? `${FEE[i.fee.feeStatus] ?? i.fee.feeStatus}${i.fee.feeCents ? ` ${formatCents(i.fee.feeCents)}` : ""}` : null,
  };
}

export default async function PipelinePage({ searchParams }: PageProps<"/pipeline">) {
  const user = await requireServiceOffice();
  const { lost, view: rawView, hidden: rawHidden } = await searchParams;
  const includeLost = lost === "1";
  const view = (BOARD_VIEWS.find((v) => v.id === rawView) ?? BOARD_VIEWS[0]).id as BoardView;
  const showHidden = rawHidden === "1";
  const [leads, hidden, custom] = await Promise.all([listBoardLeads(user, { includeLost }), hiddenStages(), leadBoardColumns()]);
  const inView = BOARD_VIEWS.find((v) => v.id === view)!.stages as readonly LeadStage[] | null;
  const hiddenWithLeads = hidden.filter((s) => (!inView || inView.includes(s)) && leads.some((l) => l.stage === s && !l.customStageId));
  const stageIds = STAGES.map((s) => s.id).filter((s) => (s !== "lost" || includeLost) && (!inView || inView.includes(s) || (s === "lost" && view === "all")) && (showHidden || !hidden.includes(s)));
  // The owner's own columns follow their built-in stage when that stage belongs to this view (even if it's hidden).
  const columns: BoardColumn[] = STAGES.flatMap((s) => [
    ...(stageIds.includes(s.id) ? [{ id: s.id, label: s.label, hint: s.enters }] : []),
    ...custom.filter((c) => c.after === s.id && (!inView || inView.includes(s.id))).map((c) => ({ id: `c:${c.id}`, label: c.name, hint: `Your own column after ${s.label}. Moving a card here texts no one; any stage change takes it out.` })),
  ]);
  const href = (over: { view?: string; lost?: boolean; hidden?: boolean }) => {
    const q = new URLSearchParams();
    const v = over.view ?? view;
    if (v !== "all") q.set("view", v);
    if (over.lost ?? includeLost) q.set("lost", "1");
    if (over.hidden ?? showHidden) q.set("hidden", "1");
    const str = q.toString();
    return str ? `/pipeline?${str}` : "/pipeline";
  };
  const info = await boardVisitInfo(leads.map((l) => l.id));

  const board: BoardLead[] = leads.map((l) => ({
    id: l.id,
    title: l.title,
    trade: l.trade,
    stage: l.stage,
    column: l.customStageId ? `c:${l.customStageId}` : l.stage,
    customerName: l.customer.name,
    street: l.property?.street ?? null,
    assignee: l.assignedTo?.name ?? null,
    stageChangedAt: l.stageChangedAt.toISOString(),
    requested: l.bookings[0] ? `${dateLabel(l.bookings[0].date)}, ${windowLabel(l.bookings[0].window)}` : null,
    labels: l.labels,
    ...badges(info.get(l.id)),
  }));

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-center gap-4 px-4 py-3">
        <h1 className="text-2xl font-semibold tracking-tight">Pipeline</h1>
        <span className="text-sm text-gray-500">
          {leads.length} lead{leads.length === 1 ? "" : "s"}
          {user.role === "tech" ? " assigned to you" : ""}
        </span>
        <Link href={href({ lost: !includeLost })} className="text-sm text-brand underline">
          {includeLost ? "Hide lost" : "Show lost"}
        </Link>
        {(showHidden || hiddenWithLeads.length > 0) && (
          <Link href={href({ hidden: !showHidden })} className="text-sm text-brand underline">
            {showHidden ? "Hide hidden columns" : `Show hidden columns (${leads.filter((l) => !l.customStageId && hiddenWithLeads.includes(l.stage)).length} leads)`}
          </Link>
        )}
        <Link href="/leads/new" className="btn-primary ml-auto">
          New lead
        </Link>
      </div>
      <nav aria-label="Board views" className="flex gap-1 px-4 pb-2">
        {BOARD_VIEWS.map((v) => (
          <Link key={v.id} href={href({ view: v.id })} aria-current={v.id === view ? "page" : undefined} className={`px-3 py-1 text-sm ${v.id === view ? "rounded-md bg-brand text-white" : "text-gray-700 hover:bg-gray-100"}`}>
            {v.label}
          </Link>
        ))}
      </nav>
      <PipelineBoard leads={board} columns={columns} />
    </div>
  );
}

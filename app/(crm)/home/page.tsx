import type { Metadata } from "next";
import { JOB_EVENT_LABEL } from "@/lib/services/job-schedule";
import Link from "next/link";
import { companyScope } from "@/lib/company-scope";
import { formatCents } from "@/lib/money";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { easternYmd } from "@/lib/services/dispatch";
import { homeSummary } from "@/lib/services/home";
import { goalProgress } from "@/lib/services/goals";
import { isOwner } from "@/lib/services/actor";
import { GoalsSection } from "./goals";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { Badge } from "@/components/ui/badge";
import { formatYmd, timeAgo } from "@/lib/format";

export const metadata: Metadata = { title: "Home" };

const clock = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(d);
const VISIT_STATUS: Record<string, string> = { scheduled: "Scheduled", en_route: "On the way", in_progress: "On site", done: "Done" };

export default async function HomePage() {
  const { user, current } = await companyScope();
  const today = easternYmd(new Date());
  const [h, goals] = await Promise.all([homeSummary(user, current, today), isOwner(user) ? goalProgress(user, current.id, today) : null]);
  const first = (user.name ?? "").split(/\s+/)[0];
  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" }).format(new Date());

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      <h1 className="text-3xl font-semibold tracking-tight">{first ? `Hi ${first}` : "Home"}</h1>
      <p className="mt-1 text-gray-600">
        {dateLabel}, {current.name}
      </p>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {h.kind === "service" ? (
          <>
            <Tile label="Visits today" value={String(h.visits.length)} href="/dispatch" />
            <Tile label="New requests" value={String(h.newLeads)} href="/pipeline" />
            <Tile label="Estimates waiting" value={String(h.waiting.length)} href="/pipeline" />
            {h.money ? <Tile label="Owed to you" value={formatCents(h.money.totalCents)} sub={h.money.late ? `${h.money.late} late` : undefined} href="/reports" alert={h.money.late > 0} /> : <Tile label="Unread texts" value={String(h.unread)} href="/texts" alert={h.unread > 0} />}
          </>
        ) : (
          <>
            <Tile label="Open jobs" value={String(h.openJobCount)} sub={h.inProgress ? `${h.inProgress} in progress` : undefined} href="/jobs" />
            <Tile label="Tasks due" value={String(h.tasksDue.length === 10 ? "10+" : h.tasksDue.length)} href="/tasks" alert={h.tasksDue.some((t) => t.dueOn! < today)} />
            <Tile label="Open purchase orders" value={String(h.openPos)} href="/purchase-orders" />
            {h.money && <Tile label="Owed to you" value={formatCents(h.money.totalCents)} sub={h.money.late ? `${h.money.late} late` : undefined} href="/invoices" alert={h.money.late > 0} />}
          </>
        )}
      </div>

      {goals && (
        <GoalsSection
          companyId={current.id}
          progress={goals}
          soldHelp={current.kind === "service" ? "Sold = estimates signed this month (the chosen package, before tax)." : "Sold = proposals and change orders customers accepted this month."}
        />
      )}

      {h.kind === "service" ? (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Panel title="Today's schedule" link={{ href: "/calendar", label: "Calendar" }}>
            {h.visits.length === 0 ? (
              <Empty text="Nothing on the schedule today." />
            ) : (
              h.visits.map((v) => (
                <Row key={v.id} href={`/leads/${v.leadId}`} title={`${clock(v.start)} · ${v.lead.customer.name}`} sub={[v.kind === "estimate" ? "Estimate" : "Job visit", v.tech?.name ?? "Needs tech", formatAddress(v.lead.property)].filter(Boolean).join(", ")} right={VISIT_STATUS[v.status] ?? v.status} />
              ))
            )}
          </Panel>
          <Panel title="Estimates waiting for an answer" link={{ href: "/pipeline", label: "Pipeline" }}>
            {h.waiting.length === 0 ? (
              <Empty text="No estimates out right now." />
            ) : (
              h.waiting.map((p) => <Row key={p.id} href={`/leads/${p.leadId}`} title={p.lead.customer.name} sub={`${p.lead.title} · ${p.status === "viewed" ? "Opened" : "Sent"} ${p.sentAt ? timeAgo(p.sentAt) : ""}`} />)
            )}
          </Panel>
          {h.money && h.unread > 0 && (
            <Panel title="Texts" link={{ href: "/texts", label: "Open inbox" }}>
              <Row href="/texts?show=unread" title={`${h.unread} unread`} sub="Customers waiting for a reply" />
            </Panel>
          )}
        </div>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Panel title="Today on the job schedule" link={{ href: "/schedule", label: "Job schedule" }}>
            {h.scheduleToday.length === 0 && h.appointments.length === 0 ? (
              <Empty text="Nothing on the schedule today." />
            ) : (
              <>
                {h.appointments.map((d) => (
                  <Row key={d.id} href={`/sales/${d.id}`} title={`${clock(d.appointmentAt!)} · ${d.customer.name}`} sub={[d.appointmentType || "Appointment", d.title, d.appointmentWith && `with ${d.appointmentWith}`].filter(Boolean).join(", ")} />
                ))}
                {h.scheduleToday.map((e) => (
                  <Row key={e.id} href={`/jobs/${e.job.id}?tab=schedule`} title={`${e.startTime ? `${e.startTime} · ` : ""}${e.title || e.job.title}`} sub={[JOB_EVENT_LABEL[e.type], e.job.number, e.job.customer?.name].filter(Boolean).join(", ")} />
                ))}
              </>
            )}
          </Panel>
          <Panel title="Tasks due" link={{ href: "/tasks", label: "All tasks" }}>
            {h.tasksDue.length === 0 ? (
              <Empty text="Nothing due. Nice." />
            ) : (
              h.tasksDue.map((t) => (
                <Row key={t.id} href={t.deal ? `/sales/${t.deal.id}?tab=tasks` : t.job ? `/jobs/${t.job.id}?tab=tasks` : "/tasks"} title={t.title} sub={[t.dueOn! < today ? `Overdue (${formatYmd(t.dueOn!)})` : "Today", t.deal?.title, t.job?.number].filter(Boolean).join(", ")} />
              ))
            )}
          </Panel>
          <Panel title="Open jobs" link={{ href: "/jobs", label: "All jobs" }}>
            {h.openJobs.length === 0 ? (
              <Empty text="No open jobs." />
            ) : (
              h.openJobs.map((j) => (
                <Row key={j.id} href={`/jobs/${j.id}`} title={`${j.number ?? ""} · ${j.title}`} sub={[j.customer?.name, j.startDate ? `Starts ${formatYmd(j.startDate)}` : ""].filter(Boolean).join(", ")} right={<Badge label={JOB_STATUS_LABEL[j.status]} tone={JOB_STATUS_TONE[j.status]} />} />
              ))
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub, href, alert }: { label: string; value: string; sub?: string; href: string; alert?: boolean }) {
  return (
    <Link href={href} className="card block p-4 transition hover:border-brand/40 hover:shadow">
      <div className="text-sm text-gray-600">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${alert ? "text-rose-700" : "text-gray-900"}`}>{value}</div>
      {sub && <div className="text-xs text-rose-700">{sub}</div>}
    </Link>
  );
}

function Panel({ title, link, children }: { title: string; link: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="card">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        <Link href={link.href} className="text-sm text-brand hover:underline">
          {link.label}
        </Link>
      </div>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}

function Row({ href, title, sub, right }: { href: string; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-gray-900">{title}</div>
          {sub && <div className="truncate text-sm text-gray-500">{sub}</div>}
        </div>
        {right && <span className="shrink-0 text-sm text-gray-600">{right}</span>}
      </Link>
    </li>
  );
}

function Empty({ text }: { text: string }) {
  return <li className="px-4 py-6 text-sm text-gray-500">{text}</li>;
}

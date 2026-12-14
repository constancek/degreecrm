import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { PRESETS, reportRange } from "@/lib/report-range";
import { easternYmd } from "@/lib/services/dispatch";
import { goalHistory } from "@/lib/services/goals";
import { contractReport, jobReport, moneyReport, owedReport, salesReport, visitReport, type SalesRow } from "@/lib/services/reports";

export const metadata: Metadata = { title: "Reports" };
const money = (c: number) => formatCents(c, { cents: c % 100 !== 0 });
const monthName = (m: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${m}-15T12:00:00Z`));
const percent = (n: number | null) => (n == null ? "" : `${n}%`);

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const { user, current } = await companyScope();
  if (user.role !== "owner") redirect("/jobs");
  const range = reportRange(await searchParams, easternYmd(new Date()));
  const service = current.kind === "service";
  const [cash, owed, jobs, sales, visits, contracts, goals] = await Promise.all([
    moneyReport(user, current.id, range),
    owedReport(user, current.id),
    jobReport(user, current.id, range),
    service ? salesReport(user, range) : null,
    service ? visitReport(user, range) : null,
    service ? null : contractReport(user, current.id, range),
    goalHistory(user, current.id, easternYmd(new Date())),
  ]);
  const ofGoal = (c: number, goal: number | null) => (goal ? `${Math.round((c / goal) * 100)}%` : "");
  const query = `from=${range.from}&to=${range.to}`;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{current.shortName} reports</h1>
        <p className="text-sm text-gray-600">
          {formatYmd(range.from)} to {formatYmd(range.to)}
        </p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <nav aria-label="Dates" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {PRESETS.map((p) => (
            <Link key={p.id} href={`/reports?range=${p.id}`} aria-current={p.id === range.preset ? "page" : undefined} className={p.id === range.preset ? "font-semibold" : "text-brand underline"}>
              {p.label}
            </Link>
          ))}
        </nav>
        {/* Keyed: picking a preset has to refresh the two boxes. */}
        <form key={query} className="flex flex-wrap items-end gap-2">
          <label>
            <span className="label">From</span>
            <input type="date" name="from" required defaultValue={range.from} className="input" />
          </label>
          <label>
            <span className="label">To</span>
            <input type="date" name="to" required defaultValue={range.to} className="input" />
          </label>
          <button className="btn-secondary">Show</button>
        </form>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Received" value={money(cash.inCents)} />
        {sales && <Stat label="Sold to new leads" value={money(sales.all.soldCents)} note={`${sales.all.sold} of ${sales.all.estimates} estimates`} />}
        {contracts && <Stat label="Billed" value={money(contracts.billedCents)} note={`${contracts.invoices} ${contracts.invoices === 1 ? "invoice" : "invoices"}`} />}
        <Stat label="Profit on finished jobs" value={money(jobs.profitCents)} note={jobs.marginPercent == null ? "No jobs finished" : `${jobs.marginPercent}% of ${money(jobs.priceCents)}`} />
        <Stat label="Owed to you today" value={money(owed.totalCents)} />
      </dl>

      <Section title="Monthly goals">
        <Table
          head={["Month", "Collected", "Of goal", "Sold", "Of goal"]}
          rows={goals.rows.map((m) => [monthName(m.month), money(m.collectedCents), ofGoal(m.collectedCents, goals.goals.collectedCents), money(m.soldCents), ofGoal(m.soldCents, goals.goals.soldCents)])}
        />
        <p className="mt-3 text-sm text-gray-600">
          The last six months, whatever dates are picked above; this month so far. {service ? "Sold = estimates signed (the chosen package, before tax)." : "Sold = proposals and change orders accepted."}{" "}
          {goals.goals.collectedCents || goals.goals.soldCents ? "Goals are set on Home." : "Set goals on Home."}
        </p>
      </Section>

      <Section title="Money in and out" download={cash.inCents ? `/reports/export?what=payments&${query}` : undefined} downloadLabel="Download payments">
        {cash.months.length === 0 ? (
          <Empty>No money recorded in these dates.</Empty>
        ) : (
          <>
            <Table head={["Month", "Received", "Materials", "Crew", "Other costs", "Left"]} rows={cash.months.map((m) => [monthName(m.month), money(m.inCents), money(m.materialsCents), money(m.crewCents), money(m.otherCents), money(m.leftCents)])} />
            <p className="mt-3 text-sm text-gray-600">Costs are paid purchase orders, crew payments and other job costs recorded here. Rent, insurance, wages and other overhead aren&apos;t included.</p>
            {cash.methods.length > 0 && <p className="mt-1 text-sm text-gray-600">Received by {cash.methods.map((m) => `${m.method.toLowerCase().replace("quickbooks", "QuickBooks")} ${money(m.amountCents)}`).join(", ")}.</p>}
          </>
        )}
      </Section>

      <Section title="Owed to you today" download={owed.rows.length ? "/reports/export?what=owed" : undefined}>
        {owed.rows.length === 0 ? (
          <Empty>Nobody owes anything.</Empty>
        ) : (
          <>
            <Table head={["How late", "Amount"]} rows={owed.buckets.map((b) => [b.label, money(b.amountCents)])} />
            <div className="mt-4">
              <Table
                head={["Customer", "For", service ? "Finished or due" : "Due", "Owed"]}
                textColumns={3}
                rows={owed.rows.map((r) => [
                  r.who,
                  <Link key="l" href={r.href} className="text-brand hover:underline">
                    {r.what}
                  </Link>,
                  formatYmd(r.dueOn),
                  money(r.amountCents),
                ])}
              />
            </div>
          </>
        )}
      </Section>

      <Section title="Finished jobs" download={jobs.rows.length ? `/reports/export?what=jobs&${query}` : undefined}>
        {jobs.rows.length === 0 ? (
          <Empty>No jobs were finished in these dates.</Empty>
        ) : (
          <>
            <Table
              head={["Job", "Finished", "Price", "Costs", "Profit", "Margin"]}
              textColumns={2}
              rows={jobs.rows.map((j) => [
                <Link key="l" href={`/jobs/${j.id}`} className="text-brand hover:underline">
                  {j.name}
                </Link>,
                formatYmd(j.finishedOn),
                money(j.priceCents),
                j.costCents ? money(j.costCents) : "None recorded",
                money(j.profitCents),
                percent(j.marginPercent),
              ])}
            />
            {service && <p className="mt-3 text-sm text-gray-600">Prices are before sales tax.</p>}
          </>
        )}
      </Section>

      {contracts && (
        <Section title="New work">
          <p className="mt-2 text-sm">{contracts.jobs === 0 ? "No jobs were added in these dates." : `${contracts.jobs} ${contracts.jobs === 1 ? "job" : "jobs"} added, worth ${money(contracts.contractCents)} in contracts. Jobs still being estimated don't count.`}</p>
        </Section>
      )}

      {sales && (
        <Section title="Sales">
          {sales.all.leads === 0 ? (
            <Empty>No leads came in during these dates.</Empty>
          ) : (
            <>
              <p className="mt-1 text-sm text-gray-600">Leads that came in during these dates, and how they turned out so far. Amounts are before sales tax.</p>
              <div className="mt-3">
                <SalesTable first="Came from" rows={[...sales.sources, sales.all]} />
              </div>
              {sales.heard.length > 0 && (
                <div className="mt-5">
                  <SalesTable first="Heard about us" rows={sales.heard} />
                </div>
              )}
              <div className="mt-5">
                <SalesTable first="Assigned to" rows={sales.people} />
              </div>
            </>
          )}
        </Section>
      )}

      {visits && (
        <Section title="Finished visits">{visits.length === 0 ? <Empty>No visits were finished in these dates.</Empty> : <Table head={["Person", "Estimate visits", "Job visits"]} rows={visits.map((v) => [v.name, v.estimates, v.jobs])} />}</Section>
      )}
    </div>
  );
}

function SalesTable({ first, rows }: { first: string; rows: SalesRow[] }) {
  return <Table head={[first, "Leads", "Estimates", "Sold", "Lost", "Estimates sold", "Average sale", "Total sold"]} rows={rows.map((r) => [r.label, r.leads, r.estimates, r.sold, r.lost, percent(r.closePercent), r.sold ? money(r.averageCents) : "", money(r.soldCents)])} />;
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card p-4">
      <dt className="text-sm text-gray-600">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
      {note && <dd className="mt-0.5 text-sm text-gray-600">{note}</dd>}
    </div>
  );
}

function Section({ title, download, downloadLabel = "Download", children }: { title: string; download?: string; downloadLabel?: string; children: React.ReactNode }) {
  return (
    <section className="card p-4" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {download && (
          <a href={download} className="text-sm text-brand underline">
            {downloadLabel}
          </a>
        )}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="mt-2 text-sm text-gray-600">{children}</p>;

/** The first `textColumns` columns read left to right; the rest are numbers, lined up on the right. */
function Table({ head, rows, textColumns = 1 }: { head: string[]; rows: React.ReactNode[][]; textColumns?: number }) {
  const align = (i: number) => (i < textColumns ? "text-left" : "text-right tabular-nums whitespace-nowrap");
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b text-xs text-gray-600">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`py-2 pr-4 font-medium last:pr-0 ${align(i)}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r, n) => (
            <tr key={n}>
              {r.map((c, i) => (
                <td key={i} className={`py-2 pr-4 last:pr-0 ${align(i)}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

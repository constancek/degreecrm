import type { Metadata } from "next";
import Link from "next/link";
import { PlanPayButton, PlanVisitButtons, RenewPlanButton, TemplateButton } from "@/components/ops/plan-parts";
import { formatYmd } from "@/lib/format";
import { perBilling } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { RecurringVisitButtons } from "@/components/ops/recurring-parts";
import { listPlanTemplates, plansDue } from "@/lib/services/plans";
import { recurringDue } from "@/lib/services/recurring-work";
import { requireServiceOffice } from "@/lib/session";
import { addMonths } from "@/lib/ymd";

export const metadata: Metadata = { title: "Service plans" };

export default async function PlansPage() {
  const user = await requireServiceOffice();
  const [due, templates, recurring] = await Promise.all([plansDue(user), listPlanTemplates(user), recurringDue(user)]);
  const { today } = due;
  const who = (c: { id: string; name: string }) => (
    <Link href={`/customers/${c.id}`} className="font-medium text-brand hover:underline">
      {c.name}
    </Link>
  );
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Service plans</h1>
        <p className="text-sm text-gray-600">
          {due.activeCount} active {due.activeCount === 1 ? "plan" : "plans"}, worth {formatCents(due.yearlyCents)} a year. Start one from a customer&apos;s page.
        </p>
      </div>

      <Section title="Visits due through next month" empty="No visits due." count={due.visits.length}>
        {due.visits.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div>
              {who(v.plan.customer)}
              <div className="text-gray-600">
                {v.plan.name}, <span className={v.dueOn < today ? "text-red-700" : ""}>due {formatYmd(v.dueOn)}</span>
                {v.plan.property && `, ${formatAddress(v.plan.property)}`}
              </div>
            </div>
            <PlanVisitButtons id={v.id} leadId={v.leadId} />
          </li>
        ))}
      </Section>

      <Section title="Recurring work due through next month" empty="No recurring work due." count={recurring.length}>
        {recurring.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div>
              {who(v.work.customer)}
              <div className="text-gray-600">
                {v.work.title}, <span className={v.dueOn < today ? "text-red-700" : ""}>due {formatYmd(v.dueOn)}</span>
                {v.work.property && `, ${formatAddress(v.work.property)}`}
              </div>
            </div>
            <RecurringVisitButtons id={v.id} leadId={v.leadId} />
          </li>
        ))}
      </Section>

      <Section title="Bills to collect" empty="Nothing owed." count={due.bills.length}>
        {due.bills.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div>
              {who(b.plan.customer)}
              <div className="text-gray-600">
                {formatCents(b.amountCents)} for {b.plan.name}, due {formatYmd(b.dueOn)}
              </div>
            </div>
            <PlanPayButton billId={b.id} amount={formatCents(b.amountCents)} today={today} />
          </li>
        ))}
      </Section>

      <Section title="Ending in the next two months" empty="None ending soon." count={due.renewals.length}>
        {due.renewals.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div>
              {who(p.customer)}
              <div className={p.renewsOn < today ? "text-red-700" : "text-gray-600"}>
                {p.name}, {p.renewsOn < today ? "ended" : "ends"} {formatYmd(p.renewsOn)}
              </div>
            </div>
            <RenewPlanButton id={p.id} until={formatYmd(addMonths(p.renewsOn, 12))} />
          </li>
        ))}
      </Section>

      <section className="card p-4 text-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">What we sell</h2>
          {user.role === "owner" && <TemplateButton />}
        </div>
        {templates.length === 0 ? (
          <p className="mt-2 text-gray-600">No plan types yet.</p>
        ) : (
          <ul className="mt-2 divide-y">
            {templates.map((t) => (
              <li key={t.id} className={`flex items-start justify-between gap-4 py-3 ${t.active ? "" : "text-gray-500"}`}>
                <div>
                  <span className="font-medium">{t.name}</span>
                  {!t.active && " (not sold anymore)"}
                  <div className="text-gray-600">
                    {formatCents(t.priceCents)} {perBilling(t.billing)}, {t.visitsPerYear} {t.visitsPerYear === 1 ? "visit" : "visits"} a year, {t._count.plans} active
                  </div>
                  {t.description && <p className="whitespace-pre-line text-gray-600">{t.description}</p>}
                </div>
                {user.role === "owner" && <TemplateButton template={{ id: t.id, name: t.name, description: t.description, trade: t.trade, priceCents: t.priceCents, billing: t.billing, visitsPerYear: t.visitsPerYear, active: t.active }} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Section({ title, empty, count, children }: { title: string; empty: string; count: number; children: React.ReactNode }) {
  return (
    <section className="card p-4 text-sm">
      <h2 className="text-base font-semibold">
        {title}
        {count > 0 && ` (${count})`}
      </h2>
      {count === 0 ? <p className="mt-2 text-gray-600">{empty}</p> : <ul className="mt-2 divide-y">{children}</ul>}
    </section>
  );
}

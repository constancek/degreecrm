import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { eventChipStyle } from "@/lib/appointment-types";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { formatDateTime, formatYmd } from "@/lib/format";
import { INVOICE_STATE_LABEL, INVOICE_STATE_TONE, PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { QUOTE_STATUS_LABEL } from "@/lib/quote-math";
import { dealValue } from "@/lib/services/deals";
import type { ContactTabsData } from "@/lib/services/contact-tabs";
import { createDealAction } from "../../deal-actions";
import { NewDealFields } from "../../sales/deal-fields";
import type { BookingLinkDraft } from "@/lib/services/booking-forms";
import { SendBookingLink } from "../../appointments/send-booking-link";
import { NewAppointment, type NewAppointmentProps } from "../../appointments/new-appointment";

const WHEN = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const money = (c: number) => formatCents(c, { cents: true });
const kb = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The tab names with counts, DripJobs' order. */
export function contactTabLabels(d: ContactTabsData, notes: number) {
  const c = d.counts;
  return [
    ["profile", "Information"],
    ["deals", `Deals (${c.deals})`],
    ["work", `Proposals / Jobs (${c.work})`],
    ["appointments", `Appointments (${c.appointments})`],
    ["invoices", `Invoices (${c.invoices})`],
    ["payments", `Payments (${c.payments})`],
    ["tasks", `Tasks (${c.tasksOpen} Open)`],
    ["activity", `Notes (${notes})`],
    ["files", `Attachments (${c.files})`],
    ["emails", `Emails (${c.emails})`],
    ["texts", `SMS (${c.texts})`],
  ] as const;
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="card p-4 text-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
const Empty = ({ text }: { text: string }) => <p className="text-gray-600">{text}</p>;

/** One Bulldog contact tab (everything but Information and Notes, which the page draws itself). */
export function ContactTabPanel({
  tab,
  d,
  customer,
  companyId,
  companyShort,
  sources,
  appointment,
  bookingLink,
}: {
  tab: string;
  d: ContactTabsData;
  customer: { id: string; name: string; email: string | null; phone: string | null };
  companyId: string;
  companyShort: string;
  sources: string[];
  appointment: Omit<NewAppointmentProps, "fixed" | "label">;
  bookingLink: BookingLinkDraft | null;
}) {
  if (tab === "deals")
    return (
      <Panel
        title="Deals"
        action={
          <FormDialog button="New Lead" title={`New lead for ${customer.name}`} submit="Add lead" wide action={createDealAction.bind(null, companyId, customer.id)}>
            <NewDealFields fixedCustomer={customer.name} sources={sources} />
          </FormDialog>
        }
      >
        {d.deals.length === 0 ? (
          <Empty text="No deals yet." />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {d.deals.map((x) => (
              <li key={x.id} aria-label={x.title} className="border border-gray-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/sales/${x.id}`} className="font-semibold text-brand hover:underline">
                    {x.title}
                  </Link>
                  <span className="text-xs text-gray-600">{x.stage === "won" ? "Won" : x.archivedAt ? "Archived" : "Open"}</span>
                </div>
                <p className="mt-1 text-gray-700">Stage: {DEAL_STAGE_LABEL[x.stage]}</p>
                {x.property && (
                  <p className="text-gray-700">
                    Address: {x.property.street}, {x.property.city}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between">
                  <span className="font-semibold tabular-nums">{money(dealValue(x))}</span>
                  <Link href={`/sales/${x.id}`} className="btn-secondary">
                    View Deal
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );

  if (tab === "work")
    return (
      <Panel
        title="Proposals / Jobs"
        action={
          <Link href={`/jobs/new?customer=${customer.id}`} className="btn-secondary">
            New {companyShort} job
          </Link>
        }
      >
        <h3 className="font-medium text-gray-900">Proposals</h3>
        {d.quotes.length === 0 ? (
          <Empty text="No proposals yet." />
        ) : (
          <table className="mt-1 w-full text-left">
            <thead className="text-xs text-gray-600">
              <tr>
                <th className="py-1 font-medium">Proposal</th>
                <th className="font-medium">Job</th>
                <th className="font-medium">Status</th>
                <th className="font-medium">Sent</th>
                <th className="text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {d.quotes.map((q) => (
                <tr key={q.id}>
                  <td className="py-1.5">
                    <Link href={`/quotes/${q.id}`} className="code text-brand hover:underline">
                      {q.number}
                    </Link>
                  </td>
                  <td>{q.displayName || q.job.title}</td>
                  <td>{QUOTE_STATUS_LABEL[q.status]}</td>
                  <td>{q.sentAt ? formatDateTime(q.sentAt) : ""}</td>
                  <td className="text-right tabular-nums">{money(q.acceptedTotalCents ?? q.job.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3 className="mt-4 font-medium text-gray-900">Jobs</h3>
        {d.jobs.length === 0 ? (
          <Empty text="No jobs yet." />
        ) : (
          <ul className="mt-1 divide-y divide-gray-100">
            {d.jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <Link href={`/jobs/${j.id}`} className="font-medium text-brand hover:underline">
                  {j.title}
                </Link>
                <Badge label={JOB_STATUS_LABEL[j.status]} tone={JOB_STATUS_TONE[j.status]} />
                <span className="code text-gray-500">{j.number}</span>
                <span className="ml-auto tabular-nums">{j.totalCents ? money(j.totalCents) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );

  if (tab === "appointments")
    return (
      <Panel title="Appointments" action={
          <span className="flex flex-wrap gap-2">
            {bookingLink && <SendBookingLink draft={bookingLink} to={customer} />}
            <NewAppointment {...appointment} fixed={customer} label="New Appointment" />
          </span>
        }>
        {d.appointments.length === 0 ? (
          <Empty text="No appointments yet." />
        ) : (
          <ul className="space-y-2">
            {d.appointments.map((a) => (
              <li key={a.key}>
                <Link href={a.href} style={eventChipStyle(a.color)} className="block border-l-4 p-2 hover:brightness-95">
                  <span className="font-semibold">{a.type}</span>, {WHEN.format(a.start)}
                  {a.userName && <span className="text-gray-700">, with {a.userName}</span>}
                  {a.address && <span className="block text-xs text-gray-700">{a.address}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );

  if (tab === "invoices")
    return (
      <Panel title="Invoices">
        {d.invoices.length === 0 ? (
          <Empty text="No invoices yet." />
        ) : (
          <table className="w-full text-left">
            <thead className="text-xs text-gray-600">
              <tr>
                <th className="py-1 font-medium">Invoice</th>
                <th className="font-medium">Job</th>
                <th className="font-medium">Issued</th>
                <th className="font-medium">Due</th>
                <th className="font-medium">Status</th>
                <th className="text-right font-medium">Total</th>
                <th className="text-right font-medium">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {d.invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-1.5">
                    <Link href={`/invoices/${inv.id}`} className="code text-brand hover:underline">
                      {inv.number}
                    </Link>
                  </td>
                  <td>{inv.title || inv.job.title}</td>
                  <td>{formatYmd(inv.issuedOn)}</td>
                  <td>{formatYmd(inv.dueOn)}</td>
                  <td>
                    <span className={`px-1.5 py-0.5 text-xs ${INVOICE_STATE_TONE[inv.sums.state]}`}>{INVOICE_STATE_LABEL[inv.sums.state]}</span>
                  </td>
                  <td className="text-right tabular-nums">{money(inv.sums.totalCents)}</td>
                  <td className="text-right tabular-nums">{money(inv.sums.balanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    );

  if (tab === "payments")
    return (
      <Panel title="Payments">
        {d.payments.length === 0 ? (
          <Empty text="No payments yet." />
        ) : (
          <table className="w-full text-left">
            <thead className="text-xs text-gray-600">
              <tr>
                <th className="py-1 font-medium">Date</th>
                <th className="font-medium">Invoice</th>
                <th className="font-medium">Method</th>
                <th className="font-medium">Reference</th>
                <th className="text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {d.payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-1.5">{formatYmd(p.paidOn)}</td>
                  <td>
                    <Link href={`/invoices/${p.invoice.id}`} className="code text-brand hover:underline">
                      {p.invoice.number}
                    </Link>
                    {p.isDeposit && <span className="ml-1 text-xs text-gray-500">deposit</span>}
                  </td>
                  <td>{PAY_METHOD_LABEL[p.method]}</td>
                  <td>{p.reference}</td>
                  <td className="text-right tabular-nums">
                    {money(p.amountCents)}
                    {p.refundedCents > 0 && <span className="block text-xs text-rose-700">{money(p.refundedCents)} refunded</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    );

  if (tab === "tasks")
    return (
      <Panel
        title="Tasks"
        action={
          <Link href="/tasks" className="btn-secondary">
            Open Tasks
          </Link>
        }
      >
        {d.tasks.length === 0 ? (
          <Empty text="No tasks about this contact. Add one from a deal or job (Tasks tab)." />
        ) : (
          <ul className="divide-y divide-gray-100">
            {d.tasks.map((t) => (
              <li key={t.id} className="py-2">
                <span className={t.doneAt ? "text-gray-500 line-through" : "font-medium"}>{t.title}</span>
                <span className="block text-xs text-gray-600">
                  {[
                    t.doneAt ? `Done by ${t.doneByName || "someone"}` : t.dueOn ? `Due ${formatYmd(t.dueOn)}` : "No due day",
                    t.assignedTo ? `for ${t.assignedTo.name}` : "for anyone",
                  ].join(", ")}
                  {t.deal && (
                    <>
                      {", deal "}
                      <Link href={`/sales/${t.deal.id}`} className="text-brand hover:underline">
                        {t.deal.title}
                      </Link>
                    </>
                  )}
                  {t.job && (
                    <>
                      {", job "}
                      <Link href={`/jobs/${t.job.id}`} className="text-brand hover:underline">
                        {t.job.title}
                      </Link>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );

  if (tab === "files")
    return (
      <Panel title="Attachments">
        {d.files.length === 0 ? (
          <Empty text="No attachments yet. Add photos and PDFs on a job's Files tab." />
        ) : (
          <ul className="divide-y divide-gray-100">
            {d.files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-x-3 py-2">
                <a href={`/jobs/${f.job.id}/files/${f.id}`} className="font-medium text-brand hover:underline">
                  {f.name}
                </a>
                <span className="text-xs text-gray-600">
                  {kb(f.size)}, job{" "}
                  <Link href={`/jobs/${f.job.id}`} className="text-brand hover:underline">
                    {f.job.title}
                  </Link>
                  , {f.uploadedByName || "someone"}, {formatDateTime(f.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );

  if (tab === "emails" || tab === "texts") {
    const list = tab === "emails" ? d.emails : d.sms;
    return (
      <Panel title={tab === "emails" ? "Emails" : "SMS"}>
        {list.length === 0 ? (
          <Empty text={tab === "emails" ? "No emails sent to this contact yet." : "No texts sent to this contact yet."} />
        ) : (
          <ul className="divide-y divide-gray-100">
            {list.map((m) => (
              <li key={m.id} className="py-2">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-medium">{m.subject || m.body.slice(0, 80)}</span>{" "}
                    <span className="text-xs text-gray-600">
                      to {m.to}, {formatDateTime(m.sentAt ?? m.createdAt)},{" "}
                      {m.status === "sent" ? "sent" : m.status === "scheduled" ? `scheduled for ${formatDateTime(m.sendAt)}` : m.status === "failed" ? `not sent (${m.error})` : m.status}
                    </span>
                  </summary>
                  <p className="mt-1 whitespace-pre-wrap text-gray-700">{m.body}</p>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );
  }
  return null;
}

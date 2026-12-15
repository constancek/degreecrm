import { estimateDrips } from "@/lib/services/drips";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EquipmentList } from "@/components/ops/equipment";
import {
  CancelPlanButton,
  PlanPayButton,
  PlanVisitButtons,
  RenewPlanButton,
  StartPlanButton,
  UndoPlanPayment,
  UndoVisitDone,
} from "@/components/ops/plan-parts";
import { CustomFieldsCard } from "@/components/records/custom-fields-card";
import { RecurringVisitButtons, StartRecurringButton, StopRecurringButton, UndoRecurringVisit } from "@/components/ops/recurring-parts";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { Field, FormDialog } from "@/components/ui/form-dialog";
import { formatDateTime, formatYmd } from "@/lib/format";
import { PAY_METHOD_LABEL, perBilling } from "@/lib/invoice-labels";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { formatPhone } from "@/lib/phone";
import { NotFoundError, runsService } from "@/lib/services/actor";
import { listCompanies } from "@/lib/services/companies";
import { recordFields } from "@/lib/services/custom-fields";
import { customerRecurringWork } from "@/lib/services/recurring-work";
import { REPEAT_LABEL, type RepeatRule } from "@/lib/repeat";
import {
  customerHistory,
  contactOwners,
  contactSources,
  customerMoney,
  getCustomer,
} from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";
import { customerPlans, listPlanTemplates } from "@/lib/services/plans";
import { companyScope } from "@/lib/company-scope";
import { CopyLink } from "@/components/ui/copy-link";
import { currentPortal } from "@/lib/services/portal";
import { openPortalAction, revokePortalAction } from "../../portal-actions";
import { createStatementAction } from "../../statement-actions";
import { StatementFields } from "@/components/invoices/statement-fields";
import { SendPanel as MessagePanel } from "@/components/messages/send-panel";
import { STATEMENT_KIND_LABEL, listStatements, type StatementKind } from "@/lib/services/statements";
import { requireOffice } from "@/lib/session";
import { TRADES, stageInfo } from "@/lib/stages";
import { addMonths } from "@/lib/ymd";
import {
  addAddressAction,
  addContactAction,
  customerLeadAction,
  deleteContactAction,
  deleteCustomerAction,
  updateCustomerAction,
} from "../../customer-actions";
import { CustomerFields } from "../customer-fields";
import { addChannelAction, archiveCustomerAction, labelAddressAction, removeChannelAction } from "../../business-actions";
import { contactKindLabel, contactKindOf, customerSource } from "@/lib/customer-source";
import { contactTabs } from "@/lib/services/contact-tabs";
import { appointmentSmsTemplate } from "@/lib/services/appointments";
import { dealOwners } from "@/lib/services/deals";
import { scheduleUsers } from "@/lib/services/job-schedule";
import { dealSources } from "@/lib/services/sales-list";
import { appSettingsOf } from "@/lib/services/app-settings";
import { listLeadSources } from "@/lib/services/lead-sources";
import { createAppointmentAction } from "../../appointment-actions";
import { bookingLinkDraft } from "@/lib/services/booking-forms";
import { ContactTabPanel, contactTabLabels } from "./contact-tabs";
import { OPT_OUTS } from "@/lib/auto-messages";
import { optOutsAction } from "../../drip-actions";

export const metadata: Metadata = { title: "Customer" };

const TABS = ["profile", "work", "plans", "activity", "deals", "appointments", "invoices", "payments", "tasks", "files", "emails", "texts"] as const;
const BULLDOG_ONLY: readonly string[] = ["deals", "appointments", "invoices", "payments", "tasks", "files", "emails", "texts"];
type Tab = (typeof TABS)[number];

export default async function CustomerPage({
  params,
  searchParams,
}: PageProps<"/customers/[id]">) {
  const user = await requireOffice();
  const { id } = await params;
  const asked = String((await searchParams).tab ?? "");
  let tab: Tab = (TABS as readonly string[]).includes(asked)
    ? (asked as Tab)
    : "profile";
  const c = await getCustomer(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const service = runsService(user);
  const [{ leads, jobs, activity }, plans, templates, companies] =
    await Promise.all([
      customerHistory(user, id),
      customerPlans(user, id),
      service ? listPlanTemplates(user) : [],
      listCompanies(user),
    ]);
  const today = easternYmd(new Date());
  const [money, moreFields, recurring] = await Promise.all([
    customerMoney(user, id, today),
    recordFields(user, "customer", id).catch(() => []),
    customerRecurringWork(user, id),
  ]);
  const remodel = companies.find((x) => x.kind === "remodel");
  const sellable = templates.filter((t) => t.active);
  // Bulldog's look: money cards across the top and pill tabs, like the remodeling CRM the office used before.
  const bulldogLook = (await companyScope()).current.kind === "remodel";
  const portal = bulldogLook && remodel ? await currentPortal(user, id, remodel.id) : null;
  const statements = bulldogLook && remodel ? await listStatements(user, remodel.id, id) : [];
  const settings = await appSettingsOf(remodel?.id ?? "");
  const extras = bulldogLook && remodel ? { sources: await contactSources(user, remodel.id), owners: await contactOwners(user), kinds: settings.contactTypes } : undefined;
  if (!bulldogLook && BULLDOG_ONLY.includes(tab)) tab = "profile";
  // Bulldog's contact tabs (DripJobs): deals, proposals/jobs, appointments, invoices, payments, tasks, files, messages.
  const tabsData = bulldogLook && remodel ? await contactTabs(user, remodel.id, id, today) : null;
  const apptProps =
    tabsData && remodel && tab === "appointments"
      ? await Promise.all([scheduleUsers(user, remodel.id), dealOwners(user, remodel.id), dealSources(user, remodel.id), appointmentSmsTemplate(remodel.id), estimateDrips(user, remodel.id)]).then(([users, owners, sources, smsTemplate, drips]) => ({
          ...drips,
          action: createAppointmentAction.bind(null, remodel.id),
          contacts: [],
          businesses: [],
          users,
          owners,
          sources,
          me: user.id,
          day: today,
          smsTemplate,
          types: settings.eventTypes,
          confirmEstimates: settings.estimateConfirm,
        }))
      : null;
  const bookingLink = tabsData && remodel && tab === "appointments" ? await bookingLinkDraft(user, remodel.id) : null;
  const dealSourceNames = tabsData && remodel && tab === "deals" ? (await listLeadSources(user, remodel.id)).map((x) => x.name) : [];
  const PILL: Record<Tab, string> = {
    profile: "bg-violet-50",
    work: "bg-emerald-50",
    plans: "bg-sky-50",
    activity: "bg-amber-50",
    deals: "bg-rose-50",
    appointments: "bg-sky-50",
    invoices: "bg-lime-50",
    payments: "bg-teal-50",
    tasks: "bg-orange-50",
    files: "bg-stone-100",
    emails: "bg-indigo-50",
    texts: "bg-cyan-50",
  };

  const editDialog = (
    <FormDialog
      button="Edit"
      title={`Edit ${c.name}`}
      wide
      action={updateCustomerAction.bind(null, id)}
    >
      <CustomerFields
        c={{
          name: c.name,
          phone: formatPhone(c.phone),
          email: c.email ?? "",
          type: c.type,
          notes: c.notes ?? "",
          tags: c.tags.join(", "),
          billTo: c.billTo,
          referredBy: c.referredBy,
          doNotService: c.doNotService,
          doNotServiceReason: c.doNotServiceReason,
          contactKind: c.contactKind,
          leadSource: customerSource(c),
          ownerId: c.ownerId ?? "",
          website: c.website,
          fax: c.fax,
          emailLabel: c.emailLabel,
          phoneLabel: c.phoneLabel,
        }}
        extra={extras}
      />
    </FormDialog>
  );
  const [first, ...rest] = c.name.trim().split(/\s+/);
  const navTabs: (readonly [Tab, string, number])[] = tabsData
    ? contactTabLabels(tabsData, activity.length).map(([k, l]) => [k, l, 0] as const)
    : [
        ["profile", "Profile", 0],
        ["work", "Jobs and leads", jobs.length + leads.length],
        ...(service ? ([["plans", "Service plans", plans.length]] as const) : []),
        ["activity", "Activity", 0],
      ];

  return (
    <div
      className={
        bulldogLook
          ? "grid w-full gap-4 px-4 py-5 sm:px-6"
          : "mx-auto grid w-full max-w-6xl gap-4 p-4 lg:grid-cols-[1fr_340px]"
      }
    >
      {bulldogLook && (
        <section
          aria-label="Money"
          className="grid gap-4 sm:grid-cols-3"
        >
          <div className="rounded-lg border border-brand/30 bg-brand/10 p-4">
            <div className="text-xs font-medium text-gray-600">
              Open balance
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {formatCents(money.owedCents, { cents: true })}
            </div>
          </div>
          <div className="card p-4">
            <div className="text-xs font-medium text-gray-600">
              Lifetime revenue
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {formatCents(money.paidCents, { cents: true })}
            </div>
          </div>
          <div className="card p-4">
            <div className="text-xs font-medium text-gray-600">
              Unpaid invoices
            </div>
            <div className="mt-1 text-2xl font-semibold">
              {money.unpaidInvoices} open
            </div>
          </div>
        </section>
      )}
      <div className="min-w-0 space-y-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
            <Link href="/customers" className="text-brand hover:underline">
              Customers
            </Link>
            {" › "}
            {c.name}
          </nav>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-semibold tracking-tight">{c.name}</h1>
            {c.type === "commercial" && (
              <Badge label="Business" tone="bg-gray-100 text-gray-700" />
            )}
            {c.tags.map((t) => (
              <Badge key={t} label={t} tone="bg-gray-100 text-gray-700" />
            ))}
            {c.archivedAt && <Badge label="Archived" tone="bg-gray-200 text-gray-700" />}
            {bulldogLook && remodel && c.phone && (
              <Link href={`/chat?c=${c.id}`} className="btn-secondary ml-auto">
                Chat
              </Link>
            )}
          </div>
          {c.business && (
            <p className="mt-1 text-sm">
              Contact of{" "}
              <Link href={`/businesses/${c.business.id}`} className="text-brand hover:underline">
                {c.business.dba || c.business.legalName}
              </Link>
            </p>
          )}
        </div>
        {bulldogLook && remodel && (
          <section aria-label="Opt-outs" className="card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">Opt-outs</h2>
                <p className="text-sm text-gray-700">{OPT_OUTS.filter((o) => c[o.key]).map((o) => o.label.replace("Opt out of ", "No ")).concat(c.emailSuppressed ? ["Email suppressed"] : []).join(" · ") || "Gets drips, blasts, reminders, emails and texts."}</p>
                <p className="text-xs text-gray-500">Drips, blasts and reminders skip what is ticked. Every drip email has an unsubscribe link where {c.name.split(" ")[0]} can change these.</p>
              </div>
              <FormDialog button="Edit opt-outs" title="Opt-outs" action={optOutsAction.bind(null, id)}>
                {OPT_OUTS.map((o) => (
                  <label key={o.key} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name={o.key} defaultChecked={c[o.key]} /> {o.label}
                  </label>
                ))}
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="emailSuppressed" defaultChecked={c.emailSuppressed} /> Email suppressed (it bounced or they complained)
                </label>
              </FormDialog>
            </div>
          </section>
        )}
        {bulldogLook && remodel && (
          <section aria-label="Customer portal" className="card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">Customer portal</h2>
                <p className="text-xs text-gray-500">One private link where {c.name} sees every proposal, change order and invoice {remodel.name} sent them. Nothing is sent from here; copy the link and share it.</p>
              </div>
              {portal ? (
                <ActionButton className="btn-secondary text-red-700" ask="Turn off this link? It stops working; you can make a new one later." action={revokePortalAction.bind(null, id, remodel.id)}>
                  Turn off link
                </ActionButton>
              ) : (
                <ActionButton className="btn-secondary" action={openPortalAction.bind(null, id, remodel.id)}>
                  Make portal link
                </ActionButton>
              )}
            </div>
            {portal && (
              <>
                <CopyLink link={portal.link} label="Customer portal link" />
                <p className="text-xs text-gray-500">{portal.lastViewedAt ? `Last opened ${formatDateTime(portal.lastViewedAt)}` : "Not opened yet"}</p>
              </>
            )}
          </section>
        )}
        {bulldogLook && remodel && (
          <section aria-label="Statements" className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">Statements</h2>
                <p className="text-xs text-gray-500">What {c.name} owes {remodel.name}: open invoices, or every invoice in a period. Download the PDF, or email or text the statement link.</p>
              </div>
              <FormDialog button="Make statement" title="Make a statement" submit="Make statement" action={createStatementAction.bind(null, remodel.id, id)}>
                <StatementFields today={today} monthStart={`${today.slice(0, 8)}01`} />
              </FormDialog>
            </div>
            {statements.length > 0 && (
              <ul className="divide-y border-t text-sm">
                {statements.slice(0, 5).map((st, n) => (
                  <li key={st.id} aria-label={`Statement made ${formatDateTime(st.createdAt)}`} className="space-y-2 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {st.kind === "range" ? `${formatYmd(st.fromOn!)} to ${formatYmd(st.toOn!)}` : STATEMENT_KIND_LABEL[st.kind as StatementKind]}
                        <span className="block text-xs text-gray-500">
                          Made {formatDateTime(st.createdAt)}
                          {st.createdByName && ` by ${st.createdByName}`}
                        </span>
                      </span>
                      <span className="flex flex-wrap gap-2">
                        <a href={`/statements/${st.id}/pdf`} className="btn-secondary">
                          Download PDF
                        </a>
                        <a href={st.link} target="_blank" rel="noreferrer" className="btn-secondary">
                          Customer view
                        </a>
                      </span>
                    </div>
                    {n < 3 && <MessagePanel actor={user} kind="statement" id={st.id} noun="statement" path={`/customers/${id}`} />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {c.doNotService && (
          <p
            role="status"
            className="rounded-md bg-rose-50 p-3 text-sm text-rose-900"
          >
            <strong>Do not service.</strong> {c.doNotServiceReason}
          </p>
        )}

        <nav
          aria-label="Customer sections"
          className={
            bulldogLook
              ? "flex flex-wrap gap-2"
              : "flex gap-1 overflow-x-auto border-b border-gray-200"
          }
        >
          {navTabs.map(([key, label, count]) => (
            <Link
              key={key}
              href={
                key === "profile"
                  ? `/customers/${id}`
                  : `/customers/${id}?tab=${key}`
              }
              aria-current={tab === key ? "page" : undefined}
              className={
                bulldogLook
                  ? `rounded-full border-2 px-4 py-1.5 text-sm whitespace-nowrap text-gray-800 ${PILL[key]} ${tab === key ? "border-brand font-semibold" : "border-transparent hover:border-gray-300"}`
                  : `-mb-px border-b-2 px-3 py-2.5 text-sm whitespace-nowrap ${tab === key ? "border-brand font-semibold text-gray-900" : "border-transparent text-gray-600 hover:text-gray-900"}`
              }
            >
              {label}
              {!bulldogLook && count > 0 && (
                <span className="ml-1.5 rounded-full bg-gray-100 px-1.5 text-xs text-gray-600">
                  {count}
                </span>
              )}
            </Link>
          ))}
        </nav>
        {tabsData && remodel && tab !== "profile" && tab !== "activity" && (
          <ContactTabPanel
            tab={tab}
            d={tabsData}
            customer={{ id, name: c.name, email: c.email, phone: c.phone }}
            bookingLink={bookingLink}
            companyId={remodel.id}
            companyShort={remodel.shortName}
            sources={dealSourceNames}
            appointment={apptProps ?? { action: createAppointmentAction.bind(null, remodel.id), contacts: [], businesses: [], users: [], owners: [], sources: [], me: user.id, day: today, smsTemplate: "", types: [] }}
          />
        )}
        {!tabsData && tab === "work" && (
          <section className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Work</h2>
              <div className="flex flex-wrap gap-2">
                {service && (
                  <FormDialog
                    button="New lead"
                    title={`New lead for ${c.name}`}
                    submit="Create lead"
                    action={customerLeadAction.bind(null, id)}
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field
                        label="What do they need"
                        name="title"
                        wide
                        required
                        maxLength={200}
                      />
                      <label>
                        <span className="label">Trade</span>
                        <select name="trade" className="input">
                          {TRADES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {c.properties.length > 0 && (
                        <label>
                          <span className="label">Address</span>
                          <select name="propertyId" className="input">
                            {c.properties.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.street}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  </FormDialog>
                )}
                {remodel && (
                  <Link
                    href={`/jobs/new?customer=${id}`}
                    className="btn-secondary"
                  >
                    New {remodel.shortName} job
                  </Link>
                )}
              </div>
            </div>
            {leads.length + jobs.length === 0 ? (
              <p className="mt-2 text-sm text-gray-600">Nothing yet.</p>
            ) : (
              <ul className="mt-2 divide-y text-sm">
                {jobs.map((j) => (
                  <li
                    key={j.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                  >
                    <Link
                      href={`/jobs/${j.id}`}
                      className="font-medium text-brand hover:underline"
                    >
                      {j.title}
                    </Link>
                    <Badge
                      label={JOB_STATUS_LABEL[j.status]}
                      tone={JOB_STATUS_TONE[j.status]}
                    />
                    <span className="text-gray-500">
                      {[`${j.company.shortName} job`, j.number]
                        .filter(Boolean)
                        .join(" ")}
                    </span>
                    <span className="ml-auto tabular-nums">
                      {j.totalCents ? formatCents(j.totalCents) : ""}
                    </span>
                  </li>
                ))}
                {leads.map((l) => (
                  <li
                    key={l.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                  >
                    <Link
                      href={`/leads/${l.id}`}
                      className="font-medium text-brand hover:underline"
                    >
                      {l.title}
                    </Link>
                    <span className="text-gray-500">
                      Lead, {stageInfo(l.stage).label.toLowerCase()},{" "}
                      {formatYmd(easternYmd(l.createdAt))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {bulldogLook && tab === "profile" && (
          <>
            <div className="flex items-center justify-between">
              <p className="text-sm text-gray-600">
                Customer since {formatYmd(easternYmd(c.createdAt))}
              </p>
              <span className="flex flex-wrap gap-2">
                {editDialog}
                <ActionButton
                  className="btn-secondary"
                  ask={c.archivedAt ? undefined : `Archive ${c.name}? They leave the contact list (tick Show archived to see them). Nothing else changes.`}
                  action={archiveCustomerAction.bind(null, id, !c.archivedAt)}
                >
                  {c.archivedAt ? "Bring back" : "Archive contact"}
                </ActionButton>
              </span>
            </div>
            <section className="rounded-lg border border-gray-200 bg-gray-50/50 p-5">
              <h2 className="flex items-center gap-3 border-b border-gray-200 pb-3 text-base font-medium">
                <span aria-hidden className="flex size-7 items-center justify-center rounded-md bg-brand/10 text-brand">●</span>
                Personal Information
              </h2>
              <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                {(
                  [
                    ["First name", first ?? ""],
                    ["Last name", rest.join(" ")],
                    [c.emailLabel ? `Email (${c.emailLabel})` : "Email", c.email ?? ""],
                    [c.phoneLabel ? `Phone (${c.phoneLabel})` : "Phone", c.phone ?? ""],
                    ...(c.website ? [["Website", c.website]] : []),
                    ...(c.fax ? [["Fax", c.fax]] : []),
                    ...(c.referredBy ? [["Referred by", c.referredBy]] : []),
                  ] as [string, string][]
                ).map(([label, v]) => [label.split(" (")[0]!, v, label] as const).map(([k, v, label]) => (
                  <div key={label}>
                    <dt className="text-xs font-medium text-gray-500">{label}</dt>
                    <dd className="mt-1 break-all text-gray-900">
                      {k === "Email" && v ? (
                        <a href={`mailto:${v}`} className="text-brand hover:underline">{v}</a>
                      ) : k === "Phone" && v ? (
                        <a href={`tel:${v}`} className="text-brand hover:underline">{formatPhone(v)}</a>
                      ) : k === "Website" && v ? (
                        <a href={/^https?:/i.test(v) ? v : `https://${v}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">{v}</a>
                      ) : (
                        v || "—"
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-medium text-gray-500">More emails and phone numbers</div>
                  <FormDialog button="+ Add email or phone" title="Add an email or phone number" submit="Add" action={addChannelAction.bind(null, id)}>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label>
                        <span className="label">Kind</span>
                        <select name="kind" className="input">
                          <option value="email">Email</option>
                          <option value="phone">Phone</option>
                        </select>
                      </label>
                      <Field label="Email or number" name="value" required maxLength={200} />
                      <Field label="Label" name="label" maxLength={40} placeholder="Work, Mobile…" />
                    </div>
                  </FormDialog>
                </div>
                {c.channels.length === 0 ? (
                  <p className="mt-1 text-gray-500">None.</p>
                ) : (
                  <ul aria-label="More emails and phone numbers" className="mt-1 divide-y">
                    {c.channels.map((ch) => (
                      <li key={ch.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <span>
                          {ch.kind === "phone" ? (
                            <a href={`tel:${ch.value}`} className="text-brand hover:underline">{formatPhone(ch.value)}</a>
                          ) : (
                            <a href={`mailto:${ch.value}`} className="text-brand hover:underline">{ch.value}</a>
                          )}
                          {ch.label && <span className="text-gray-500"> ({ch.label})</span>}
                        </span>
                        <ActionButton className="text-xs text-red-700 underline" ask="Remove this?" action={removeChannelAction.bind(null, ch.id)}>
                          Remove
                        </ActionButton>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {c.notes && (
                <div className="mt-4 text-sm">
                  <div className="text-xs font-medium text-gray-500">Notes</div>
                  <p className="mt-1 break-words whitespace-pre-line">{c.notes}</p>
                </div>
              )}
            </section>
            <section aria-label="Contact settings" className="rounded-lg border border-gray-200 bg-gray-50/50 p-5">
              <h2 className="flex items-center gap-3 border-b border-gray-200 pb-3 text-base font-medium">
                <span aria-hidden className="flex size-7 items-center justify-center rounded-md bg-sky-100 text-sky-700">≡</span>
                Contact Settings
              </h2>
              <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-medium text-gray-500">Contact type</dt>
                  <dd className="mt-1">{contactKindLabel(contactKindOf(c))}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-gray-500">Lead source</dt>
                  <dd className="mt-1">{customerSource(c) || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-gray-500">Salesperson</dt>
                  <dd className="mt-1">{c.owner?.name ?? "—"}</dd>
                </div>
              </dl>
            </section>
            <section className="rounded-lg border border-gray-200 bg-gray-50/50 p-5">
              <h2 className="flex items-center gap-3 border-b border-gray-200 pb-3 text-base font-medium">
                <span aria-hidden className="flex size-7 items-center justify-center rounded-md bg-emerald-100 text-emerald-700">⌂</span>
                Addresses
              </h2>
              <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
                <div className="space-y-3">
                  {c.properties.length === 0 && <p className="text-gray-500">No address yet.</p>}
                  {c.properties.map((p, i) => (
                    <div key={p.id}>
                      <div className="font-medium">
                        {p.label || (i === 0 ? "Job address" : "Other address")}{" "}
                        <a
                          className="ml-1 text-xs text-brand hover:underline"
                          target="_blank"
                          rel="noreferrer"
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formatAddress(p))}`}
                        >
                          View map
                        </a>
                      </div>
                      <div className="mt-1">{formatAddress(p)}</div>
                      {p.notes && <div className="text-gray-600">Access: {p.notes}</div>}
                      <FormDialog button="Label" title={`Label for ${p.street}`} className="mt-1 text-xs text-brand underline" action={labelAddressAction.bind(null, p.id)}>
                        <Field label="Label" name="label" maxLength={40} defaultValue={p.label} placeholder="Home, Office, Rental…" />
                      </FormDialog>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="font-medium">Billing address</div>
                  {c.billTo ? (
                    <div className="mt-1 whitespace-pre-line">{c.billTo}</div>
                  ) : (
                    <div className="mt-1 text-gray-500 italic">Same as job address</div>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
        {tab === "profile" &&
          !bulldogLook &&
          c.properties.map((p) => (
            <section key={p.id} className="card p-4">
              <h2 className="font-semibold">{formatAddress(p)}</h2>
              {p.notes && (
                <p className="text-sm text-gray-600">Access: {p.notes}</p>
              )}
              <EquipmentList
                propertyId={p.id}
                today={today}
                items={p.equipment.map(
                  ({
                    id,
                    kind,
                    make,
                    model,
                    serial,
                    location,
                    installedOn,
                    lastServicedOn,
                    warrantyUntil,
                    notes,
                    removed,
                  }) => ({
                    id,
                    kind,
                    make,
                    model,
                    serial,
                    location,
                    installedOn,
                    lastServicedOn,
                    warrantyUntil,
                    notes,
                    removed,
                  }),
                )}
              />
            </section>
          ))}
        <FormDialog
          button="Add an address"
          title="Add an address"
          submit="Add address"
          action={addAddressAction.bind(null, id)}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Street" name="street" required maxLength={200} />
            <Field label="Unit" name="unit" maxLength={50} />
            <Field
              label="City"
              name="city"
              defaultValue="Cincinnati"
              maxLength={100}
            />
            <div className="grid grid-cols-2 gap-2">
              <Field
                label="State"
                name="state"
                defaultValue="OH"
                maxLength={2}
              />
              <Field
                label="ZIP"
                name="zip"
                inputMode="numeric"
                maxLength={10}
              />
            </div>
            <Field
              label="Access notes"
              name="notes"
              wide
              maxLength={2000}
              placeholder="Gate code, dog, where to park"
            />
          </div>
        </FormDialog>

        {service && tab === "plans" && (
          <section className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Service plans</h2>
              {sellable.length > 0 &&
                c.properties.length > 0 &&
                !c.doNotService && (
                  <StartPlanButton
                    customerId={id}
                    today={today}
                    templates={sellable.map((t) => ({
                      id: t.id,
                      label: `${t.name}, ${formatCents(t.priceCents)} ${perBilling(t.billing)}`,
                    }))}
                    properties={c.properties.map(({ id, street }) => ({
                      id,
                      street,
                    }))}
                  />
                )}
            </div>
            {plans.length === 0 && (
              <p className="mt-2 text-sm text-gray-600">
                {sellable.length === 0
                  ? "Set up a plan type on the Plans page first."
                  : c.properties.length === 0
                    ? "Add an address first."
                    : "No plan."}
              </p>
            )}
            {plans.map((p) => (
              <div key={p.id} className="mt-3 border-t pt-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{p.name}</span>
                  <Badge
                    label={
                      p.status === "cancelled"
                        ? "Cancelled"
                        : p.renewsOn <= today
                          ? "Ended"
                          : "Active"
                    }
                    tone={
                      p.status === "active" && p.renewsOn > today
                        ? "bg-emerald-50 text-emerald-800"
                        : "bg-gray-100 text-gray-600"
                    }
                  />
                  <span className="text-gray-600">
                    {formatCents(p.priceCents)} {perBilling(p.billing)}
                    {p.property && `, ${p.property.street}`},{" "}
                    {p.status === "cancelled"
                      ? `cancelled ${formatYmd(p.cancelledOn)}`
                      : `good until ${formatYmd(p.renewsOn)}`}
                  </span>
                </div>
                {p.notes && <p className="text-gray-600">{p.notes}</p>}
                <div className="mt-2 grid gap-4 sm:grid-cols-2">
                  <div>
                    <h3 className="text-gray-600">Visits</h3>
                    <ul className="divide-y">
                      {p.visits.map((v) => (
                        <li
                          key={v.id}
                          className="flex flex-wrap justify-between gap-2 py-1.5"
                        >
                          <span>
                            {v.doneOn
                              ? `Done ${formatYmd(v.doneOn)}`
                              : `Due ${formatYmd(v.dueOn)}`}
                          </span>
                          {v.doneOn ? (
                            <UndoVisitDone id={v.id} />
                          ) : (
                            <PlanVisitButtons id={v.id} leadId={v.leadId} />
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-gray-600">Bills</h3>
                    <ul className="divide-y">
                      {p.bills.map((b) => (
                        <li
                          key={b.id}
                          className="flex flex-wrap justify-between gap-2 py-1.5"
                        >
                          <span
                            className={
                              !b.paidOn && b.dueOn < today ? "text-red-700" : ""
                            }
                          >
                            {formatCents(b.amountCents)}{" "}
                            {b.paidOn
                              ? `paid ${formatYmd(b.paidOn)} (${b.method ? PAY_METHOD_LABEL[b.method] : ""})`
                              : `due ${formatYmd(b.dueOn)}`}
                          </span>
                          {b.paidOn ? (
                            user.role === "owner" && (
                              <UndoPlanPayment billId={b.id} />
                            )
                          ) : (
                            <PlanPayButton
                              billId={b.id}
                              amount={formatCents(b.amountCents)}
                              today={today}
                            />
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                {p.status === "active" && (
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    {p.renewsOn <= addMonths(today, 2) && (
                      <RenewPlanButton
                        id={p.id}
                        until={formatYmd(addMonths(p.renewsOn, 12))}
                      />
                    )}
                    <CancelPlanButton id={p.id} name={p.name} />
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
        {service && tab === "plans" && (
          <section aria-label="Recurring work" className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Recurring work</h2>
              {c.properties.length > 0 && !c.doNotService && (
                <StartRecurringButton customerId={id} today={today} properties={c.properties.map(({ id, street }) => ({ id, street }))} />
              )}
            </div>
            {recurring.length === 0 && (
              <p className="mt-2 text-sm text-gray-600">
                {c.properties.length === 0 ? "Add an address first." : "None. Use this for the same job on a schedule, like a filter change every 3 months."}
              </p>
            )}
            {recurring.map((w) => {
              const upcoming = w.visits.filter((v) => !v.doneOn && !v.skipped);
              const past = w.visits.filter((v) => v.doneOn || v.skipped);
              const shown = [...past.slice(-3), ...upcoming.slice(0, 4)];
              return (
                <div key={w.id} className="mt-3 border-t pt-3 text-sm">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium">{w.title}</span>
                    <Badge label={w.active ? "Active" : "Stopped"} tone={w.active ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-600"} />
                    <span className="text-gray-600">
                      {REPEAT_LABEL[w.rule as RepeatRule] ?? w.rule}
                      {w.property && `, ${w.property.street}`}, from {formatYmd(w.startsOn)}
                      {w.endsOn ? ` until ${formatYmd(w.endsOn)}` : ""}
                    </span>
                    {w.active && <StopRecurringButton id={w.id} title={w.title} />}
                  </div>
                  {w.notes && <p className="text-gray-600">{w.notes}</p>}
                  <ul className="mt-2 divide-y">
                    {shown.map((v) => (
                      <li key={v.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                        <span className={!v.doneOn && !v.skipped && v.dueOn < today ? "text-red-700" : v.skipped ? "text-gray-500 line-through" : ""}>
                          {v.doneOn ? `Done ${formatYmd(v.doneOn)}` : `${v.skipped ? "Skipped" : "Due"} ${formatYmd(v.dueOn)}`}
                        </span>
                        {v.doneOn || v.skipped ? <UndoRecurringVisit id={v.id} skipped={v.skipped && !v.doneOn} /> : w.active || v.leadId ? <RecurringVisitButtons id={v.id} leadId={v.leadId} /> : null}
                      </li>
                    ))}
                  </ul>
                  {upcoming.length > 4 && <p className="text-xs text-gray-500">{upcoming.length - 4} more listed after these.</p>}
                </div>
              );
            })}
          </section>
        )}
        {tab === "activity" && (
          <section className="card p-4 text-sm">
            <h2 className="font-semibold">Activity</h2>
            {activity.length === 0 && (
              <p className="mt-2 text-gray-600">Nothing yet.</p>
            )}
            <ul className="mt-2 space-y-2">
              {activity.map((a) => (
                <li key={a.id}>
                  {a.body ?? a.type.replaceAll("_", " ")}
                  <div className="text-xs text-gray-500">
                    {a.user?.name ?? "System"}, {formatDateTime(a.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <aside className="min-w-0 space-y-4">
        <CustomFieldsCard record="customer" id={id} fields={moreFields} canEdit={user.role !== "tech"} />
        <section
          aria-label="Summary"
          className="card grid grid-cols-3 gap-3 p-4 text-sm lg:grid-cols-1"
          hidden={bulldogLook}
        >
          <h2 className="col-span-3 font-semibold lg:col-span-1">Summary</h2>
          <div>
            <div className="text-xs text-gray-500">Customer since</div>
            <div className="mt-0.5">{formatYmd(easternYmd(c.createdAt))}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">Lifetime value</div>
            <div className="mt-0.5 font-medium tabular-nums">
              {formatCents(money.paidCents, { cents: true })}
            </div>
          </div>
          <div>
            <div className="text-xs text-gray-500">Outstanding balance</div>
            <div
              className={`mt-0.5 font-medium tabular-nums ${money.owedCents > 0 ? "text-rose-700" : ""}`}
            >
              {formatCents(money.owedCents, { cents: true })}
            </div>
          </div>
        </section>
        {tab === "profile" && (
          <>
            <section className="card space-y-3 p-4 text-sm" hidden={bulldogLook}>
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Details</h2>
                {!bulldogLook && editDialog}
              </div>
              <Reach phone={c.phone} email={c.email} />
              {c.phone && runsService(user) && (
                <Link
                  href={`/texts/${c.id}`}
                  className="mt-1 block text-sm text-brand underline"
                >
                  Texts with Degree
                </Link>
              )}
              {c.smsOptOut && (
                <p className="text-gray-600">Asked not to get texts.</p>
              )}
              {c.billTo && (
                <div>
                  <div className="text-gray-500">Bill to</div>
                  <div className="whitespace-pre-line">{c.billTo}</div>
                </div>
              )}
              {c.referredBy && (
                <div>
                  <div className="text-gray-500">Referred by</div>
                  {c.referredBy}
                </div>
              )}
              {c.notes && (
                <p className="break-words whitespace-pre-line">{c.notes}</p>
              )}
            </section>

            <section className="card p-4 text-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Other contacts</h2>
                <FormDialog
                  button="Add"
                  title="Add a contact"
                  submit="Add contact"
                  action={addContactAction.bind(null, id)}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Name" name="name" required maxLength={200} />
                    <Field
                      label="Who they are"
                      name="label"
                      maxLength={80}
                      placeholder="Spouse, tenant, accounts payable"
                    />
                    <Field label="Phone" name="phone" type="tel" />
                    <Field label="Email" name="email" type="email" />
                  </div>
                </FormDialog>
              </div>
              <ul className="mt-1 divide-y">
                {c.contacts.map((x) => (
                  <li
                    key={x.id}
                    className="flex items-start justify-between gap-2 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-medium">{x.name}</span>{" "}
                      <span className="text-gray-500">{x.label}</span>
                      <Reach phone={x.phone} email={x.email} />
                    </div>
                    <ActionButton
                      className="icon-btn"
                      label={`Remove ${x.name}`}
                      ask={`Remove ${x.name}?`}
                      action={deleteContactAction.bind(null, x.id)}
                    >
                      ✕
                    </ActionButton>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
        {tab === "profile" &&
          user.role === "owner" &&
          leads.length + jobs.length + plans.length === 0 && (
            <ActionButton
              className="text-sm text-gray-500 underline hover:text-red-700"
              ask={`Delete ${c.name}? This can't be undone.`}
              action={deleteCustomerAction.bind(null, id)}
            >
              Delete customer
            </ActionButton>
          )}
      </aside>
    </div>
  );
}

function Reach({
  phone,
  email,
}: {
  phone: string | null;
  email: string | null;
}) {
  return (
    <div>
      {phone && (
        <a href={`tel:${phone}`} className="block text-brand hover:underline">
          {formatPhone(phone)}
        </a>
      )}
      {email && (
        <a
          href={`mailto:${email}`}
          className="block break-all text-brand hover:underline"
        >
          {email}
        </a>
      )}
    </div>
  );
}

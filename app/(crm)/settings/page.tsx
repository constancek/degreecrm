import { emailServiceFor } from "@/lib/integrations/email";
import { autoSettings } from "@/lib/services/auto-settings";
import { AutoSettings } from "./auto-settings";
import { PaymentSettingsForm } from "@/components/payments/payment-settings";
import { paymentSettings } from "@/lib/services/online-payments";
import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { listTeam } from "@/lib/services/users";
import { getDiscordStages, setDiscordStages } from "@/lib/services/settings";
import { STAGES } from "@/lib/stages";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { formatPhone } from "@/lib/phone";
import { companyScope } from "@/lib/company-scope";
import { getCompany } from "@/lib/services/company";
import { PLACEHOLDER_KEY_TERMS, PLACEHOLDER_TERMS, currentTerms } from "@/lib/services/terms";
import { listTaxRates } from "@/lib/services/tax";
import { CompanySettings, TaxSettings, TermsSettings } from "./owner-settings";
import { CalendarPanel, IntegrationsPanel } from "./integrations";
import { BooksPanel } from "./books-panel";
import { booksStatus } from "@/lib/services/books-sync";
import { connectionStatus, getIncomeAccountSetting, getQuickBooksClient } from "@/lib/services/quickbooks-auth";
import { agreementOf } from "@/lib/services/crew";
import { listCompanies } from "@/lib/services/companies";
import { TeamSettings } from "./team-settings";
import { CrewSettings } from "./crew-settings";
import { InvoiceSettings } from "./invoice-settings";
import { ProposalSettings } from "./proposal-settings";
import { DocStyleSettings, ProposalPageSettings } from "./look-settings";
import { companyLook, listCompanyDocuments } from "@/lib/services/company-look";

export const metadata: Metadata = { title: "Settings" };

const NOTICES: Record<string, string> = {
  connected: "Connected.",
  cancelled: "Connection cancelled.",
  invalid: "That connection link expired. Try again.",
  failed: "The connection failed. Try again, and check the app credentials.",
  forbidden: "Only the owner can connect QuickBooks.",
};

import { DripJobsImport } from "./dripjobs-import";
import { JobLabelSettings } from "./job-label-settings";
import { LeadSourceSettings } from "./lead-source-settings";
import { CustomFieldSettings } from "./custom-field-settings";
import { listCustomFields, recordsFor } from "@/lib/services/custom-fields";
import { listDiscounts } from "@/lib/services/discounts";
import { DiscountSettings } from "./discount-settings";
import { PipelineColumnSettings } from "./pipeline-columns";
import { CustomColumnSettings } from "./custom-columns";
import { afterChoices, customColumns } from "@/lib/services/pipeline-stages";
import { CostingSettings } from "./costing-settings";
import { BookingFormList } from "./booking-form-list";
import { listBookingForms } from "@/lib/services/booking-forms";
import { costingSettings } from "@/lib/services/costing-settings";
import { hiddenStages } from "@/lib/services/pipeline-columns";
import { listLeadSources } from "@/lib/services/lead-sources";
import { listJobLabels } from "@/lib/services/job-extras";
import { sectionsFor, type SettingsSection } from "./sections";
import { listCompanyCalendars } from "@/lib/services/company-calendars";
import { myGoogleCalendars } from "@/lib/services/google-calendars";
import { CompanyCalendarSettings } from "./company-calendars";
import { GoogleCalendarPicker } from "./google-calendar-picker";
import { COUNTS_AS, listPipelines } from "@/lib/services/pipelines";
import { automationEditorData } from "@/lib/services/automations";
import { PipelineSettings } from "./pipelines";
import { AutomationSettings } from "./automations";
import { CompanyNotifySettings, EmailSettings, MyNotifySettings, TemplateSettings } from "./message-settings";
import { emailSettings, listTemplates } from "@/lib/services/messaging";
import { notifySettings } from "@/lib/services/notify";
import { appSettings } from "@/lib/app-settings";
import { dealOwners } from "@/lib/services/deals";
import { myProfile } from "@/lib/services/profile";
import { AppDefaultSettings, CalendarSettings } from "./app-settings";
import { ProfileSettings } from "./profile-settings";
import { BUSINESS_TYPES } from "@/lib/services/company-info";
import { CompanyInfoSettings } from "./company-info";
import { listCrews } from "@/lib/services/crews";
import { CrewListSettings } from "./crew-list";

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const user = await requireUser();
  const sp = await searchParams;
  const isOwner = user.role === "owner";
  const allowed = sectionsFor(isOwner).filter((s) => !("href" in s));
  const fromLinks = sp.calendar || sp.quickbooks ? "connections" : null;
  const section: SettingsSection = allowed.find((s) => s.key === sp.section)?.key ?? fromLinks ?? allowed[0]!.key;

  async function disconnect(formData: FormData) {
    "use server";
    const me = await requireUser();
    await db.oAuthToken.updateMany({
      where: { userId: me.id, clientId: String(formData.get("clientId")), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    revalidatePath("/settings");
  }

  async function saveDiscord(formData: FormData) {
    "use server";
    const me = await requireUser();
    await setDiscordStages(me, formData.getAll("stage").map(String));
    revalidatePath("/settings");
  }

  if (section === "company") {
    const [company, { current }] = await Promise.all([getCompany(), companyScope()]);
    const remodel = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    return (
      <div className="flex flex-col gap-4">
        <div className={current.kind === "remodel" ? "order-last" : ""}>
          <CompanySettings company={company} phoneDisplay={formatPhone(company.phone)} alertPhoneDisplay={formatPhone(company.ownerAlertPhone)} />
        </div>
        {remodel.map((c) => (
          <CompanyInfoSettings key={c.id} company={{ ...c, phone: formatPhone(c.phone), tax: (c.quoteTaxBps / 100).toFixed(2) }} types={BUSINESS_TYPES} />
        ))}
      </div>
    );
  }

  if (section === "terms") {
    const terms = await currentTerms();
    return <TermsSettings version={terms?.version ?? null} body={terms?.body ?? PLACEHOLDER_TERMS} keyTerms={terms?.keyTerms ?? PLACEHOLDER_KEY_TERMS} />;
  }

  if (section === "taxes") {
    const taxRates = await listTaxRates();
    return <TaxSettings rates={taxRates.map((r) => ({ state: r.state, county: r.county, rateBps: r.rateBps }))} />;
  }

  if (section === "crew") {
    const companies = await listCompanies(user);
    return (
      <div className="space-y-4">
        {companies.map((c) => (
          <CrewSettings key={c.id} companyId={c.id} name={c.name} legalName={c.legalName} phone={formatPhone(c.phone)} textFrom={formatPhone(c.textFrom)} agreementText={agreementOf(c)} version={c.agreementVersion} usesMainNumber={c.kind === "service"} />
        ))}
      </div>
    );
  }

  if (section === "invoices") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">Degree of Comfort invoices come from QuickBooks; these settings are for Bulldog&apos;s own invoices.</p>
        {companies.map((c) => (
          <InvoiceSettings key={c.id} companyId={c.id} name={c.name} payInstructions={c.payInstructions} dueDays={c.invoiceDueDays} logo={c.logoPath ? `/brand/logo?company=${c.id}&v=${c.logoVersion}` : null} />
        ))}
      </div>
    );
  }

  if (section === "proposals") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">Defaults for new Bulldog proposals. The terms are copied onto each proposal when it is sent, so changing them here doesn&apos;t change proposals already out.</p>
        {companies.map((c) => (
          <ProposalSettings key={c.id} companyId={c.id} name={c.name} terms={c.quoteTerms} taxBps={c.quoteTaxBps} depositBps={c.quoteDepositBps} expiresDays={c.quoteExpiresDays} />
        ))}
      </div>
    );
  }

  if (section === "pdf") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const looks = await Promise.all(companies.map((c) => companyLook(c.id)));
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">How Bulldog&apos;s proposal, change order and invoice PDFs look. The logo is under Invoices; the address and license number are under Company.</p>
        {companies.map((c, i) => (
          <DocStyleSettings key={c.id} companyId={c.id} name={c.name} style={looks[i]!.docStyle} />
        ))}
      </div>
    );
  }

  if (section === "proposal-page") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const looks = await Promise.all(companies.map((c) => companyLook(c.id)));
    const docs = await Promise.all(companies.map((c) => listCompanyDocuments(c.id)));
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">What customers see when they open a Bulldog proposal link.</p>
        {companies.map((c, i) => {
          const l = looks[i]!;
          return (
            <ProposalPageSettings
              key={c.id}
              companyId={c.id}
              name={c.name}
              website={l.website}
              reviewUrl={l.reviewUrl}
              socials={l.socials}
              page={l.page}
              hero={l.hero}
              aboutPhoto={l.aboutPhoto}
              documents={docs[i]!.map((d) => ({ id: d.id, category: d.category, name: d.name, contentType: d.contentType }))}
            />
          );
        })}
      </div>
    );
  }

  if (section === "labels") {
    const companies = await listCompanies(user);
    const lists = await Promise.all(companies.map((c) => listJobLabels(user, c.id)));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <JobLabelSettings key={c.id} companyId={c.id} name={c.name} service={c.kind === "service"} labels={lists[i]!} />
        ))}
      </div>
    );
  }

  if (section === "sources") {
    const companies = await listCompanies(user);
    const lists = await Promise.all(companies.map((c) => listLeadSources(user, c.id, { includeInactive: true, withUsage: true })));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <LeadSourceSettings key={c.id} companyId={c.id} name={c.name} service={c.kind === "service"} sources={lists[i]!} />
        ))}
      </div>
    );
  }

  if (section === "costing") return <CostingSettings companies={await costingSettings()} />;
  if (section === "pipeline") {
    const companies = await db.company.findMany({ select: { id: true, name: true, kind: true }, orderBy: { name: "asc" } });
    const boards = await Promise.all(
      companies.map(async (c) => {
        const board = c.kind === "service" ? ("lead" as const) : ("deal" as const);
        const stages = afterChoices(board).map((id) => ({ id, label: board === "lead" ? (STAGES.find((s) => s.id === id)?.label ?? id) : DEAL_STAGE_LABEL[id as keyof typeof DEAL_STAGE_LABEL] }));
        return { c, board, stages, columns: await customColumns(c.id, board) };
      }),
    );
    return (
      <div className="space-y-4">
        <PipelineColumnSettings hidden={await hiddenStages()} />
        {boards.map((b) => (
          <CustomColumnSettings key={b.c.id} companyId={b.c.id} companyName={b.c.name} board={b.board} columns={b.columns} stages={b.stages} />
        ))}
      </div>
    );
  }

  if (section === "pipelines") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const lists = await Promise.all(companies.map((c) => listPipelines(user, c.id, { includeArchived: true })));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <PipelineSettings key={c.id} companyId={c.id} name={c.name} pipelines={lists[i]!} countsAs={COUNTS_AS} />
        ))}
      </div>
    );
  }

  if (section === "automations") {
    const companies = await listCompanies(user);
    const each = await Promise.all(companies.map(async (c) => ({ c, ...(await automationEditorData(user, c.id)) })));
    return (
      <div className="space-y-4">
        {each.map((e) => (
          <AutomationSettings key={e.c.id} companyId={e.c.id} name={e.c.name} automations={e.automations} boards={e.boards} labels={e.labels} users={e.users} />
        ))}
      </div>
    );
  }

  if (section === "calendars") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const lists = await Promise.all(companies.map((c) => listCompanyCalendars(user, c.id, { includeArchived: true })));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <div key={c.id} className="space-y-4">
            <CalendarSettings company={{ id: c.id, name: c.name, settings: appSettings(c.appSettings) }} />
            <CompanyCalendarSettings companyId={c.id} name={c.name} calendars={lists[i]!} />
          </div>
        ))}
      </div>
    );
  }

  if (section === "app") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const people = await Promise.all(companies.map((c) => dealOwners(user, c.id)));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <AppDefaultSettings key={c.id} company={{ id: c.id, name: c.name, settings: appSettings(c.appSettings) }} people={people[i]!} />
        ))}
      </div>
    );
  }

  if (section === "profile") {
    const me = await myProfile(user);
    const bulldog = (await listCompanies(user)).some((c) => c.kind === "remodel");
    return <ProfileSettings me={{ name: me.name, email: me.email, phone: formatPhone(me.phone), address: me.address, emailSignature: me.emailSignature, calendarView: me.calendarView, googleAppointments: me.googleAppointments, googleJobs: me.googleJobs, google: me.googleRefreshToken ? (me.googleCalendarEmail ?? me.email) : null }} bulldog={bulldog} />;
  }

  if (section === "discounts") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const lists = await Promise.all(companies.map((c) => listDiscounts(user, c.id, { includeInactive: true })));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <DiscountSettings key={c.id} companyId={c.id} name={c.name} discounts={lists[i]!} />
        ))}
      </div>
    );
  }

  if (section === "fields") {
    const companies = await listCompanies(user);
    const lists = await Promise.all(companies.map((c) => listCustomFields(user, c.id, { includeInactive: true })));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <CustomFieldSettings key={c.id} companyId={c.id} name={c.name} records={recordsFor(c.kind)} fields={lists[i]!} />
        ))}
      </div>
    );
  }

  if (section === "team") {
    const [staff, companies] = await Promise.all([listTeam(user), listCompanies(user)]);
    return (
      <TeamSettings
        companies={companies.map(({ id, shortName }) => ({ id, name: shortName }))}
        people={staff.map((s) => ({
          id: s.id,
          name: s.name,
          email: s.email,
          role: s.role,
          companyIds: s.companyIds,
          active: s.active,
          phone: formatPhone(s.phone),
          duties: s.duties,
          signedIn: Boolean(s.lastLoginAt),
          detail: [s.googleRefreshToken && "calendar connected", s.lastLoginAt ? `last signed in ${formatDateTime(s.lastLoginAt)}` : "never signed in"].filter(Boolean).join(", "),
        }))}
      />
    );
  }

  if (section === "dripjobs") return <DripJobsImport />;

  if (section === "payments") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const values = await Promise.all(companies.map((c) => paymentSettings(user, c.id)));
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">How customers pay deposits and invoices online. Customers pay on Stripe&apos;s secure page; each payment is recorded on the invoice and a receipt is emailed.</p>
        {companies.map((c, i) => (
          <PaymentSettingsForm key={c.id} companyId={c.id} name={c.name} settings={values[i]!.settings} stripe={values[i]!.stripe} payInstructions={values[i]!.payInstructions} />
        ))}
      </div>
    );
  }

  if (section === "email") {
    const companies = await listCompanies(user);
    const values = await Promise.all(companies.map((c) => emailSettings(user, c.id)));
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">Who gets the emails and texts each company sends. A company in test mode reaches only its test addresses and numbers.</p>
        {companies.map((c, i) => (
          <EmailSettings key={c.id} companyId={c.id} name={c.name} kind={c.kind} value={values[i]!} />
        ))}
      </div>
    );
  }

  if (section === "templates") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const lists = await Promise.all(companies.map((c) => listTemplates(user, c.id)));
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">The wording of each email and text the office sends from a proposal, change order, invoice or work order. The office can still change a message before it goes.</p>
        {companies.map((c, i) => (
          <TemplateSettings key={c.id} companyId={c.id} name={c.name} templates={lists[i]!} />
        ))}
      </div>
    );
  }

  if (section === "booking") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const all = await Promise.all(companies.map((c) => listBookingForms(user, c.id)));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <BookingFormList key={c.id} companyId={c.id} name={c.name} forms={all[i]!} />
        ))}
      </div>
    );
  }

  if (section === "crews") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const all = await Promise.all(companies.map((c) => listCrews(user, c.id)));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <CrewListSettings key={c.id} companyId={c.id} name={c.name} crews={all[i]!} />
        ))}
      </div>
    );
  }

  if (section === "auto") {
    const companies = (await listCompanies(user)).filter((c) => c.kind === "remodel");
    const all = await Promise.all(companies.map((c) => autoSettings(user, c.id)));
    return (
      <div className="space-y-4">
        {companies.map((c, i) => (
          <AutoSettings key={c.id} companyId={c.id} name={c.name} {...all[i]!} />
        ))}
      </div>
    );
  }

  if (section === "alerts") {
    if (user.role === "tech") return <p className="card p-4 text-sm text-gray-600">Notifications are for the office.</p>;
    const companies = await listCompanies(user);
    const all = await Promise.all(companies.map((c) => notifySettings(user, c.id)));
    const mine = all[0]!;
    return (
      <div className="space-y-4">
        {isOwner && companies.map((c, i) => <CompanyNotifySettings key={c.id} companyId={c.id} name={c.name} events={all[i]!.events} />)}
        <MyNotifySettings events={mine.events} email={mine.email} phone={mine.phone} />
      </div>
    );
  }

  if (section === "notifications") {
    const discordStages = await getDiscordStages();
    return (
      <section className="card p-4">
        <h2 className="font-semibold">Discord: #degree-service-call</h2>
        <p className="mt-1 text-sm text-gray-600">Post to the channel when a lead enters these stages.</p>
        <form action={saveDiscord} className="mt-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {STAGES.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="stage" value={s.id} defaultChecked={discordStages.has(s.id)} />
                {s.label}
              </label>
            ))}
          </div>
          <button className="btn-secondary mt-3">Save</button>
        </form>
      </section>
    );
  }

  // Connections: everyone's own calendar and Claude; the owner also sees QuickBooks and the service checks.
  const [me, connections] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id } }),
    db.oAuthToken.findMany({
      where: { userId: user.id, revokedAt: null, refreshExpiresAt: { gt: new Date() } },
      include: { client: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const google = me.googleRefreshToken ? await myGoogleCalendars(user) : null;
  const qbo = isOwner ? await connectionStatus() : null;
  const incomeAccount = isOwner ? await getIncomeAccountSetting() : null;
  const incomeAccounts =
    isOwner && qbo?.connected
      ? await getQuickBooksClient()
          .then((c) => c?.listIncomeAccounts() ?? null)
          .catch(() => null)
      : null;
  const books = isOwner
    ? await Promise.all((await listCompanies(user)).map(async (c) => ({ id: c.id, name: c.name, status: await booksStatus(c.id) })))
    : null;
  // One row per connected client (refreshes create new token rows).
  const clients = [...new Map(connections.map((c) => [c.clientId, c])).values()];

  return (
    <div className="space-y-4">
      <CalendarPanel
        connected={Boolean(me.googleRefreshToken)}
        email={me.googleCalendarEmail}
        connectedAt={me.googleCalendarConnectedAt}
        notice={typeof sp.calendar === "string" ? (NOTICES[sp.calendar] ?? null) : null}
      >
        {google?.needsReconnect && (
          <p className="mt-3 text-sm text-gray-600">
            To show more of your Google calendars, <a href="/api/google/connect" className="underline">connect again</a> and allow the CRM to see your calendar list.
          </p>
        )}
        {google && !google.needsReconnect && <GoogleCalendarPicker calendars={google.calendars} chosen={google.chosen} />}
      </CalendarPanel>

      {books && <BooksPanel rows={books} notice={typeof sp.books === "string" ? sp.books : null} />}

      {qbo && (
        <IntegrationsPanel
          notice={typeof sp.quickbooks === "string" ? `QuickBooks: ${NOTICES[sp.quickbooks] ?? sp.quickbooks}` : null}
          incomeAccounts={incomeAccounts}
          incomeAccount={incomeAccount}
          quickbooks={{
            connected: qbo.connected,
            env: qbo.env,
            connectedAt: qbo.connected ? qbo.connectedAt : null,
            refreshExpiresAt: qbo.connected ? qbo.refreshExpiresAt : null,
          }}
          statuses={[
            { label: "Claude", ok: Boolean(process.env.ANTHROPIC_API_KEY), detail: "proposal drafting" },
            { label: `Email (${{ ses: "Amazon SES", resend: "Resend" }[emailServiceFor(process.env.EMAIL_FROM ?? "") ?? "resend"]})`, ok: Boolean(emailServiceFor(process.env.EMAIL_FROM ?? "")), detail: process.env.EMAIL_FROM ? `signed copies from ${process.env.EMAIL_FROM}` : "signed copies to customers" },
            { label: "Quo texting", ok: Boolean(process.env.QUO_API_KEY && process.env.QUO_INBOX_ID), detail: "" },
            { label: "Quo webhook secret", ok: Boolean(process.env.QUO_WEBHOOK_SECRET), detail: "for incoming texts" },
            { label: "Discord", ok: Boolean(process.env.DISCORD_SERVICE_WEBHOOK_URL), detail: "#degree-service-call" },
            { label: "Google Maps", ok: Boolean(process.env.GOOGLE_MAPS_API_KEY && process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY), detail: "geocoding, address search, dispatch map" },
            { label: "File storage", ok: Boolean(process.env.BLOB_READ_WRITE_TOKEN), detail: "Vercel Blob" },
          ]}
        />
      )}

      <section className="card p-4">
        <h2 className="font-semibold">Connect Claude</h2>
        <p className="mt-1 text-sm text-gray-600">
          In Claude, open <em>Settings → Connectors → Add custom connector</em> and paste this URL. When Claude asks
          you to sign in, use the same Google account you use for the CRM.
        </p>
        <code className="mt-3 block rounded bg-gray-100 p-2 text-sm break-all">{appUrl()}/mcp</code>
        <h3 className="mt-4 text-sm font-semibold">Your connections</h3>
        {clients.length === 0 ? (
          <p className="mt-1 text-sm text-gray-500">None yet.</p>
        ) : (
          <ul className="mt-2 divide-y text-sm">
            {clients.map((c) => (
              <li key={c.clientId} className="flex items-center justify-between py-2">
                <span>
                  {c.client.name ?? c.clientId}
                  <span className="ml-2 text-gray-500">since {formatDateTime(c.createdAt)}</span>
                </span>
                <form action={disconnect}>
                  <input type="hidden" name="clientId" value={c.clientId} />
                  <button className="btn-secondary py-1 text-xs">Disconnect</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

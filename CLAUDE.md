@AGENTS.md

# Degree of Comfort CRM

CRM for Degree of Comfort (Cincinnati HVAC / plumbing / electrical). **SPEC.md is the source of truth** for
scope, data model, integrations and build order. Build one phase at a time; don't start the next phase until
the user says so. Before each phase: post a short plan (files, models, routes, env vars) and ask design questions.

## Status

- All six phases are built (see CHANGELOG.md). Now in "test with real accounts and fix" mode.
- Review requests (owner, 2026-12-14: "customizable and on/off"): the `review_request` sequence in Settings -> Automatic
  texts (on/off, wording, delay, extra reminders). `requestReviews` still moves paid leads to review_requested the next
  morning; it starts the text only when `reviewRequestsOn()` (sequence active + review link set). HVAC maintenance is
  enrolled when the lead reaches payment_complete (`onLeadStageChanged`).

## Stack

- Next.js 16 (App Router, Turbopack, `proxy.ts` instead of middleware), React 19, TypeScript, Tailwind v4.
  Cache Components is **off**: every CRM page is per-user and request-time.
- Prisma 7 with `prisma-client` generator → `generated/prisma` (gitignored; `postinstall` regenerates) and the
  `@prisma/adapter-pg` driver adapter. Config in `prisma.config.ts`.
- Auth.js v5 (`next-auth@beta`), Google provider, JWT sessions. `lib/session.ts` re-reads the User row on every request.
- MCP: `@modelcontextprotocol/sdk`, stateless Streamable HTTP at `/mcp`, OAuth 2.1 server in `lib/oauth/server.ts`.
- Hosting: **Vercel** (web + Vercel Cron) with Postgres from Neon via the Vercel Marketplace. Documenso (Phase 3)
  will still need its own host (Railway template).

## Layout

```
proxy.ts                  host routing: APP_HOST → CRM, CLIENT_HOST (go.) → client paths only (lib/hosts.ts isClientPath), else 404; noindex everywhere
app/(crm)/                signed-in staff pages (pipeline, leads, settings) + actions.ts (server actions)
app/login                 Google sign-in (+ test login when E2E_AUTH=1)
app/oauth/*, app/.well-known/*   OAuth 2.1 for the Claude connector (DCR, PKCE S256, rotating refresh tokens)
app/mcp/route.ts          MCP endpoint; tools in lib/mcp/server.ts
app/api/intake/web        public website lead form (JSON or HTML form post; CORS allow-list; honeypot; optional Turnstile)
app/api/intake/jotform    Jotform webhook (?secret=INTAKE_WEBHOOK_SECRET)
app/api/cron/tick         Vercel Cron, every minute (Bearer CRON_SECRET) → lib/jobs/tick.ts
app/p/[token]             client proposal page: gate, options, key terms, PDF (pdf/route.ts); actions.ts
app/terms/[version]       public T&C version (markdown from the DB)
app/print/proposal/[id]   print-only page the PDF renderer opens via a short-lived HMAC link (lib/pdf.ts)
app/print/invoice|quote/[id]  Bulldog invoice / proposal PDFs (lib/pdf.ts documentPdf, components/print/doc-parts.tsx);
                          logo + address per company from Settings -> Invoices (Company.logoPath / address)
app/brand/logo            company logo from private Blob, served on both hosts
app/(crm)/proposals/[id]  editor, send panel, preview, staff PDF
app/(crm)/pricebook       price book
components/proposal       presentational parts shared by client page, preview and PDF (lib/proposal-view.ts builds the data)
prompts/                  Claude system prompt + one file per trade (read at runtime; traced into the Vercel bundle)
skills/                   Claude skills to upload to the org (proposal, my-day)
worker/index.ts           `npm run worker`: same tick on a 60 s loop (local / non-Vercel hosts)
lib/services/*            business rules. UI, MCP and intake all call these; never put rules in routes/components
lib/integrations/<svc>.ts typed client + mock per external service: discord, google-maps (geocode, routes), claude,
                          claude-text, quo, blob, email (SES / Resend), quickbooks, google-calendar
lib/services/signing.ts   built-in e-signature + signed copy; booking.ts requests/confirm; stage-moves.ts pipeline
                          drag actions; payments.ts deposits + QBO; jobs.ts completion/invoice/review;
                          visits.ts scheduling + calendar sync; dispatch.ts board + slot finder; messages.ts +
                          sequences.ts texting; financing.ts Acorn emails; quickbooks-auth.ts OAuth tokens
lib/jobs/tick.ts          every-minute scheduler (Vercel Cron / npm run worker); each step fails independently
app/(crm)/ops-actions.ts  server actions for visits, payments, invoices, texts, sequences, slot finder
app/api/webhooks/*        quo (openphone-signature HMAC), financing (?secret=), stripe, ses (SNS signature)
app/(crm)/calendar        Month/Week/3 Days/Day calendar: CRM visits + each person's Google events (lib/services/calendar.ts),
                          holidays (lib/holidays.ts), "New appointment" (existing lead or new customer → scheduleVisit)
app/privacy, app/terms-of-service   public policy pages (both hosts; linked from login, booking form, client pages)
app/(crm)/my-day          tech Today screen + /my-day/[id] appointment page (steps from lib/visit-steps.ts, brief from
                          lib/services/visit-brief.ts → lib/integrations/rentcast.ts, cached on Property.intel)
app/book                  public booking request form (go. host, embeddable: only /book may be framed)
lib/notifications/*       message builders (Discord embeds)
prisma/schema.prisma      models; prisma/seed.ts demo data
tests/                    Vitest (unit + service tests against degreecrm_test)
e2e/                      Playwright happy paths (production build on :3100 against degreecrm_test)
```

## Conventions

- Money is integer cents. Timestamps are UTC (Prisma `timestamp(3)` without zone; in raw SQL compare with
  `now() AT TIME ZONE 'UTC'`, not `now()`).
- Every external call lives in `lib/integrations/<service>.ts` with a typed client and a mock; tests swap via a setter.
- Services take an `Actor` (`lib/services/actor.ts`): staff user (role owner/tech, via web or mcp) or system.
  Techs only see leads assigned to them (`scope()` in leads.ts). Throw `NotFoundError` / `ForbiddenError` / `ValidationError`.
- Every lead mutation writes an `Activity` row (`recordActivity`), which also bumps `Lead.lastActivityAt`.
- Notifications go through `OutboxEvent` (`enqueueDiscord` inside the transaction, `flushOutboxSoon()` after);
  the tick retries with backoff. Never call Discord inline.
- Stage → Discord posts are configured in `lib/stages.ts` (`discord: true`).
- Agreed stage mapping for later phases: Documenso signing → `estimate_approved`; deposit paid does **not** change the
  stage (show a "Deposit paid" badge, create the Job); `job_scheduled` once a visit is booked.
- Next 16 specifics: `params`/`searchParams` are Promises; use `PageProps<"/route">` / `LayoutProps`; run
  `npx next typegen` if route types are stale. Read `node_modules/next/dist/docs/` before using unfamiliar APIs.
- Client components must not import modules that (transitively) import `@/lib/db`: Turbopack dev then silently
  fails to build the page (500 with a missing build-manifest). Keep client-safe helpers in pure modules
  (`lib/money.ts`, `lib/tiers.ts`, `lib/stages.ts`, `lib/format.ts`) and use `import type` for server types.
- Estimates (Proposal): three packages, tier ids good/better/best shown as Essential/Premium/Supreme (`TIER_LABELS`).
  Each package has one typed lump sum (`ProposalOption.priceCents`, pre-tax); included lines are scope text (unitCents 0);
  only optional add-ons carry prices (price book when drafting, any price on edit). Claude never sets prices.
  Totals = `packageTotals` and are stored on `ProposalOption`. `Proposal.number` (#27819…) is shared by a lead's
  revisions (`estimateNumber`). Payment schedule = `PaymentMilestone` rows after a fixed deposit, summing to 100%;
  the owner invoices milestones from the job page; the last one is the final balance invoice. Customers can Decline
  (status `declined`, lead → estimate_declined) or Request changes (activity + Discord). After signing they pick
  card / ACH (QuickBooks deposit invoice, polled) / check / Acorn (`chooseDepositMethod`). Only drafts change; a
  sent estimate gets a revision. T&C are versioned rows (`TermsVersion`), never edited in place.
- Sales tax: `taxForProperty` = county row, else statewide row; geocodes the property if the county is unknown.
- Files go through `getBlobStore()` (private Vercel Blob, or `.blobdata/` locally). Never public URLs.
- `MOCK_INTEGRATIONS=1` swaps QuickBooks, Google Calendar and email for in-process mocks (e2e uses it; the Intuit
  tokenizer stand-in at /api/dev/qbo-token 404s otherwise). Never set it in production. `setPdfRenderer` stubs Chromium in tests.
- Signing is built in (no third party): consent + T&C + phone gate + drawn/typed signature → `Signature` row with
  `contentHash`; the signed PDF (print page + certificate page) is rendered after the response, hashed, emailed and texted.
- Design target is iPad as well as phone: check 820×1180 and 1180×820. Drag uses `useBoardSensors` (mouse distance,
  touch long-press). Touch screens get 44px controls via `@media (pointer: coarse)` in globals.css.
- "Present to customer": /proposals/[id]/present (CRM) → /p/[token]/present?t= (10-min HMAC pass) sets the gate +
  presenter cookies. Build client-host redirects from `clientUrl()`, never `req.url` (it carries the internal host).
- Pipeline drags call `planStageMove` (what the stage needs) then `performStageMove` (does it). Backward moves are plain.
- Booking requests: customer picks a day + 3-hour window (lib/booking.ts); any estimate `scheduleVisit` confirms the
  pending request. Texts from numbers not in the CRM are ignored. Deleting an event in Google cancels the visit + texts.
- Dispatch pipeline (SPEC.md decision 2026-10-10): stage ids are stable but labels changed (`follow_up` = "Needs
  scheduling", `estimate_scheduled` = "Scheduled", `estimate_approved` = "Approved"); board order is `STAGES` in
  lib/stages.ts (`stageIndex` for "only forward" rules). `Visit.techId` is nullable ("Needs tech": no texts, no calendar).
  `Visit.arrivalStart/End` = window told to the customer; `start/end` = tech's calendar block. Customer wording comes
  from `arrivalOf` / `arrivalPhrase` (lib/booking.ts). Day-of: `runningLate`, `needsReschedule`, `wrapUpVisit`
  (work_now | return_visit | declined | estimate_later) in visits.ts; service call fee in payments.ts.
- Stage moves after signing: signed → estimate_approved; deposit doesn't move the stage (creates the Job); a job visit
  → job_scheduled; Start → job_in_progress; last visit done → job_completed → invoiced → payment_complete →
  review_requested. Drips start/stop in `onLeadStageChanged` (sequences.ts), called from `changeStage`.
- Calendar page: Google events are read live, never stored. Titles/links only for the viewer's own calendar; others see
  "Busy" (the privacy policy promises this). CRM-created events (crmVisitId) are skipped there and drawn from the DB.
- Times: store UTC, show/compute in America/New_York (`easternMidnight`, `easternYmd` in dispatch.ts).
- Adding a tech: owner uses Settings → Team → Add someone (`addStaff` creates an active User row, which is enough to sign
  in; no ALLOWED_EMAILS change). Deactivating the row blocks sign-in.
- Techs see only Today + Calendar + Photos (+ Account). Office pages use `requireOffice()` (tech → /my-day). A visit's buttons
  come from `visitPhase()`: only the current step's action plus the exits that fit; don't add buttons outside it.
- Look (Office Crew Suite, 2026-12-18; replaces Terrazzo): one blue design system for every suite app and both companies (source: the
  OfficeCrewSuites repo, css/tokens.css + GUIDELINE.md). app/tokens.css (theme tokens as `@theme`: paper, plate, ink, muted, rule, accent = suite
  blue, Inter for body and heads, JetBrains Mono for codes) and app/base.css; app/globals.css maps Tailwind's gray/slate/stone to the cool
  neutral ramp, blue to the suite blue, radii to 4-20px and shadows to soft blue-tinted ones. Controls are blue (`bg-brand`) for Degree
  and Bulldog alike; selected segment buttons are `rounded-md bg-brand text-white`. Shared classes are `@utility` blocks in
  `app/globals.css` (`input`, `label`, `btn-primary`, `btn-secondary`, `card`, `code`). Customer PDFs keep each company's PDF colour.

## Two companies (branch feature/master-crm, 2026-12-12)

- This app is becoming the master CRM for Degree of Comfort (`Company.kind = service`) and Bulldog Remodel Group
  (`remodel`). Status, decisions and next steps: PROJECT_STATUS.md.
- The frame (components/shell/app-shell.tsx, used by app/(crm)/layout.tsx) is a left menu in the style of field-service
  apps: company switcher, blue "+ Create" menu, grouped links with icons, Settings + user at the bottom, "Search records"
  bar on top (app/(crm)/search). Menus and Create lists per company live in layout.tsx; only link to pages that exist.
  Shrunk-to-icons is a cookie (components/shell/menu-cookie.ts). Phones get a slide-in drawer. Office lands on /home
  (lib/services/home.ts). e2e `login()` then opens /pipeline; use `switchCompany()` (e2e/helpers.ts) to change company.
- The menu's company switcher stores the company in a cookie. Pages read it with `companyScope()` (lib/company-scope.ts);
  services take a `companyId` and check `requireCompany()` / `canWorkIn()`. Never trust the cookie for access.
- `getCompany()` (services/company.ts) is Degree's customer-facing profile; the businesses are in services/companies.ts.
- One `Job` table. Service jobs have a lead + proposal (`isServiceJob` / `requireServiceJob`). Remodel jobs have neither:
  every Degree text, stage move and QuickBooks invoice starts from the lead, so none can fire for Bulldog. Keep it so.
- Purchase orders are internal only, never sent to vendors. Saves carry the `updatedAt` the editor loaded.
- Crew (`Worker`) are 1099 subs and day laborers; they never sign in. They fill in paperwork at go.<host>/onboard/<token>
  (services/onboarding.ts, every call starts from `loadInvite`); the office side is services/crew.ts. SSN/EIN and bank numbers
  are encrypted; full numbers leave the server only through `revealTin` / `revealBank` (owner only, logged). Crew files live in
  the private blob store under crew/. Crew texts go from `Company.textFrom`, never from the other company's number. Not in MCP.
- services/work.ts: work logs (`WorkEntry`), other job costs, checklists, crew payments, 1099 totals. A payment is a record,
  not a transfer; its amount comes from the entries it claims. Paid work can't be deleted, nor a job that has work. Service
  jobs are costed against the price before sales tax. 1099 threshold: `threshold1099Cents` (check it each January).
- services/invoices.ts: remodel invoices only (Degree bills through QuickBooks). Draft -> sent -> void; paid/overdue come from
  `invoiceSums`. Customers open go.<host>/i/<token> once sent. Payments are typed in, nothing is charged; an invoice with
  payments can't be edited or voided. Changes lock the row (`lock`).
- services/customers.ts: one customer list for both companies; each person sees only customers and history from companies they
  work in. `checkServiceable` blocks new work for do-not-service customers. Techs reach equipment only where they have a visit.
- services/deals.ts (Bulldog only): the sales pipeline (/sales). A `Deal` is not a Lead and never fires Degree's texts, stage
  moves or QuickBooks. "Create estimate" makes a linked Estimating job; "Won" turns it (or a new job) into a Scheduled job.
- services/quotes.ts (Bulldog only): proposals at /quotes, customer link go.<host>/q/<token>. Totals only from
  `quoteTotals` (lib/quote-math.ts; pure, shared by builder, customer page, PDF and signature hash). Only draft/sent
  proposals change (`edit`); approval locks the row, sets the job Scheduled + its total, wins the deal, makes the deposit invoice.
- services/change-orders.ts (Bulldog only): changes to an approved proposal, customer link go.<host>/co/<token>. Accepting adds
  its total to the job's total and makes its invoice (positive totals; staff or customer accept alike); an accepted one never changes (a further change is a new change order).
- Email services (2026-12-20): lib/integrations/email.ts picks by the sender's domain: `SES_DOMAINS` -> Amazon SES (ses.ts; the send-only `SES_ACCESS_KEY_ID` key, or
  `SES_ROLE_ARN` via Vercel OIDC; region us-east-2, production only), any other -> Resend. infra/aws-email.yaml = the CloudFormation stack for the CRM and Mailhub (~/mailhub).
  Permanent bounces / spam complaints -> /api/webhooks/ses (SNS signature + `SES_EVENTS_TOPIC_ARN`) -> `handleSesEvent` sets
  `Customer.emailSuppressed` and logs `email_bounced` (an alert).
- Approval invoices (owner, 2026-12-20): a proposal's deposit invoice and an accepted change order's invoice start `sent` (payments can go on at
  once) and are emailed to the customer after the response (`emailApprovalInvoiceSoon` -> `emailApprovalInvoice`, outbound.ts: same template,
  PDF, test mode and sender rules as Send). When it can't go, an `invoice_not_emailed` activity on the job says why.
- services/job-schedule.ts (Bulldog only): the Job Schedule (/schedule, Month / 3 Days) and each job's Schedule tab. A `JobEvent`
  is a plan for the office (crew days, inspections, deliveries, meetings); it never texts anyone. Saving one widens the job's
  start/end dates to cover it, never shrinks them. Degree keeps using /calendar.
- services/job-extras.ts (Bulldog only): card labels on jobs and deals (owner sets them in Settings -> Card labels; anyone in the company tags jobs;
  shown on the job, pipeline cards and list), job attachments (photos/PDFs up to 10 MB, private, office only; on Vercel the browser uploads straight to Blob via /jobs/[id]/files/upload, then `finishDirectJobUpload`), and the crew work
  order (/jobs/[id]/work-order, printable): days, approved scope (chosen package + taken options + accepted change orders), crew
  note, checklist, photos marked for it. Never shows prices. Nothing is sent. Crew link: `Job.workOrderToken` (`startCrewLink` / `stopCrewLink`), public
  go.<host>/wo/<token> via `workOrderByToken` (no customer name/phone, no job notes); photos at /wo/<token>/files/<id>.
- Degree leads use the same `JobLabel` rows (Degree company's labels; Settings -> Card labels shows both companies). `setLeadLabel`
  (job-extras.ts, runsService only); chips on the lead page and Degree pipeline cards (`leadSummaryInclude.labels`).
- services/tasks.ts (Bulldog menu; works per company): office to-dos (`Task`) with optional due day and person (nobody = anyone),
  optionally about a deal or job. /tasks (My tasks / Everyone's, To do / Done), Tasks tabs on deals and jobs. A job's Checklist
  (`JobTask`, services/work.ts) is the crew's site list and is separate. Reminder only; nothing is sent.
- services/portal.ts (Bulldog only): customer portal link go.<host>/portal/<token> (`CustomerPortal`, one live per customer +
  company, revocable). Lists only sent/accepted/rejected proposals, sent/accepted change orders and sent invoices of that company.
- services/calendar-events.ts (Degree calendar): non-job events (`CalendarEvent`: meetings, training, time off) with a date, times,
  people, location and note. Office (runsService) adds/edits/deletes at /calendar/events/[id] ("new" to add); each person on it
  sees it on their calendar (item type "event", one per person). Never texts anyone, never goes to Google Calendar.
- services/time-clock.ts (people, not companies): `TimeEntry` per stretch on the clock (`end` null while clocked in). Clock in/out
  on Today (ClockBar) and /timesheets; anyone sees their own week, the owner sees everyone, corrects/adds/deletes entries
  (`editedByName`) and downloads CSV (/timesheets/csv). Hours count on the Eastern day an entry starts. Nothing is paid or sent.
- Price book tools (pricebook.ts, owner): `priceBookRows` (CSV out, /pricebook/export), `planPriceBookImport` /
  `applyPriceBookImport` (CSV in; preview, then apply clean rows), `adjustPrices` (percent change, preview unless `apply`).
- Job templates = `ChecklistTemplate` with optional `jobTitle` / `jobNotes` / `materialsBudgetCents` / labels; New job's picker
  fills the form (client) and `createRemodelJob(..., { templateId })` adds its items and labels.
- services/goals.ts (owner): `Company.goalCollectedCents` / `goalSoldCents` (monthly; null = none). `goalProgress` (Home) and
  `goalHistory` (Reports) work the figures out from the records: collected = `moneyIn`, sold = signed estimates (Degree,
  pre-tax) or accepted quotes + change orders (Bulldog). Seed and test reset clear the goals.
- services/lead-sources.ts: `LeadSourceName` per company (owner edits). Degree `Lead.heardFrom` (validated by `heardFromValue`;
  separate from the `source` enum, which drives intake logic); Bulldog `Deal.source` stays free text with a datalist. A rename
  `updateMany`s the records. Seed and test reset clear the table.
- services/alerts.ts: the bell + /alerts. `ALERT_TYPES` = Activity types that count when `userId` is null (customer/system);
  scope = Degree leads (runsService) + jobs/deals of the person's companies; `User.alertsSeenAt` marks them seen (only forward).
  New customer-facing events should record an Activity with one of these types (or add the type) to show up.
- services/activity-feed.ts: /activity for both companies. Bulldog = jobs without a lead + deals (`FEED_KINDS`); Degree = rows with
  a lead or a Degree job (`SERVICE_FEED_KINDS`, runsService only). `feedUsers` adds techs for Degree.
- services/custom-fields.ts: `CustomField` per company + record (customer/job/lead/deal; `recordsFor(kind)`); values live in the
  record's `customFields` JSON keyed by field id, checked by kind (`saveRecordFields`, office only). Pages show
  `CustomFieldsCard` (components/records) from `recordFields(...).catch(() => [])`. Seed and test reset clear the table.
- Repeats: lib/repeat.ts (`REPEAT_RULES`, `repeatDates`, pure). Bulldog `JobEvent.seriesId` groups one "Repeat" (job-schedule.ts).
  Degree `RecurringWork` + `RecurringVisit` (services/recurring-work.ts): like plan visits without billing; the tick
  (`tickRecurringWork`, every 10 min) closes booked visits and keeps open-ended work listed 12 months ahead.
- services/company-look.ts + lib/company-look.ts (Bulldog, owner): Settings -> PDF options (`Company.docStyle`: font, logo/footer
  size, columns, signature line, links) and Settings -> Proposal page (`proposalPage`: section order, trust builders, About us,
  social proof, starting switches for new proposals; `website` / `reviewUrl` / `socials`; hero + About pictures at /brand/image;
  `CompanyDocument` rows, opened at /q/<token>/documents/<id> or /company-documents/<id>). The customer page gets them via
  `proposalBrand`. Print pages: /print/quote (DripJobs layout, includes sent/accepted change orders) and /print/change-order.
  Countersign: `Quote.countersign` + `countersignUserId`; `countersignQuote` after approval. Seed and test reset clear these.
- Builder (2026-12-14): `Quote.depositCents` (fixed deposit, wins over `depositBps`), `QuoteMilestone.cents` (fixed payment),
  `QuoteItem.kind` + `measurements`, `CatalogItem.kind`, `addCatalogItems` (Add Multiple), `Quote.propertyId` (`setQuoteAddress`;
  null = the job's address; the view's `site`). Only percent items count toward 100%.
- Sending (2026-12-14): every customer/crew email or text goes through services/messaging.ts (`sendEmailAs` / `sendTextAs`;
  `blockedReason`). `Company.sendMode` "test" (Bulldog until the owner presses Go live) = only `testEmails` / `testPhones` get
  messages; Degree is "live". Bulldog email needs `Company.emailFrom` (domain verified with Resend). services/outbound.ts: Send
  dialogs (`composeMessage` / `sendMessage`, now or `sendAt`, `OutboundMessage` = log, tick `sendDueMessages`); templates in
  lib/message-templates.ts (DripJobs keywords; `MessageTemplate` = owner's edits). services/notify.ts: `recordActivity` queues a
  "notify" outbox event for types in lib/notify-events.ts; `NotifyPref` per person (in app / email / text), `Company.notifyOff`
  per company; the bell honours both. Seed and test reset clear these. Part 2: kinds `payment_request` (an invoice; `OutboundMessage.amountCents` fills {payment-request-amount}
  as it goes; `markRequestPaid` records the payment, `paidPaymentId`), `receipt` (an InvoicePayment, email only, BCC `bccOnReceipt`;
  `emailReceipt` never throws, logs a failed row) and `change_order_accepted` (accepted change orders).
- Online payments (2026-12-14, Bulldog): services/online-payments.ts + lib/integrations/stripe.ts (REST, no SDK; live key refused
  unless STRIPE_ALLOW_LIVE=1; MOCK_INTEGRATIONS=1 = stand-in checkout at /api/dev/stripe-checkout/<id>). `Company.payments`
  (lib/payment-options.ts: fees, alternative payment, deposit/invoice defaults), `Quote.payOptions` / `Invoice.payOptions` (null =
  defaults), `Invoice.quoteId` = a proposal's deposit invoice (Approve & Pay). `PaymentCheckout` = one Stripe session; `syncCheckout`
  (customer's return + /api/webhooks/stripe) records the InvoicePayment once (`feeCents`, `checkoutId`) and emails the receipt.
  Refunds: `refundPayment` (owner, online payments only; `InvoicePayment.refundedCents` stops counting as paid in `invoiceSums`).
  Acorn (Bulldog): `Company.payments.financingOn/acornLink/financingAprBps/financingMonths`, widget on /q (`quoteFinancing`),
  /q/<token>/financing logs `financing_opened` and redirects; financing.ts puts Acorn emails on that job; /financing lists them.
- Invoice editor (Phase 4 part 1): `InvoiceAdjustment` (late_fee / discount; `applyAdjustment` fixed or % of what's owed, allowed
  after payments; `removeAdjustment`), counted by `invoiceSums` (every caller must include `adjustments`). `Invoice.taxBps` + `InvoiceItem.taxable`:
  with a rate, `saveInvoice` works `taxCents` out (`lineTaxCents`); null = typed amount. `saveInvoiceDetails` (number, salesperson,
  address; `site` on the view = `property ?? job.property`). Editor "Add from products" = active CatalogItems.
  Part 2: list filters parsed by app/(crm)/invoices/list-options.ts (page + /invoices/export CSV); `createInvoiceWithJob`
  (open job or a new one); `InvoicePayment.note` / `isDeposit`; receipts by email or text (`sendReceipt`, receipt_sms template);
  components/invoices/payment-fields.tsx is shared by the invoice page and the list's Receive payment.
- Statements (Bulldog, services/statements.ts): `Statement` row = what was asked (current | range + dates, token); figures come
  from the invoices each time (`getStatement` / `statementByToken`). Customer page -> Statements; PDF /print/statement (PrintDoc
  "statement"), office /statements/[id]/pdf, customer go.<host>/s/<token>; message kind "statement" (recordId = statement id,
  jobId null, activity on the customer).
- Contacts (Phase 5 part 1): Customer has `contactKind` (homeowner/builder/company/other; "" = from `type`, `contactKindOf`), `leadSource`
  (own column; `customerSource` falls back to the old "Lead source:" notes line), `ownerId` (salesperson), website, fax, email/phone
  labels, `archivedAt` (hidden from the list only), `businessId`. More emails/phones = `CustomerChannel`; `Property.label`. Contact list
  filters + bulk archive/export (app/(crm)/customers/contact-table.tsx; bulk forms post `id` checkboxes, `back` keeps the filters).
  services/businesses.ts: `Business` per company (legal name, DBA + `showDba`, industry from lib/business-industries.ts, address,
  billing, primary contact); balance = its contacts' sent invoices with that company. Seed and test reset clear it.
- Sales List (Phase 5 part 2, Bulldog): /sales/list + filter row on /sales (components/sales/sales-filter-bar.tsx; GET forms, the
  address holds the filters; lib/sales-list.ts parses them and works out date ranges). `dealWhere` (deals.ts) is the one query
  for both; `dealBoard` hides archived deals. services/sales-list.ts: rows, sort, paging, CSV, `setDealsArchived` (archive /
  Re-open), `SavedView` (per person + company: kind sales_columns | sales_filters; `filtersFrom` applies ?preset=). `Deal.ownerId`
  = salesperson (new deals: the contact's salesperson, else the maker). Keep dialogs out of the bulk `<form>` (buttons use `form=`).
- Appointments (Phase 5 part 3, Bulldog): services/appointments.ts + lib/appointment-types.ts (7 DripJobs event types, 22 colours,
  `DEFAULT_COLOR`). An On-Site Estimate is the deal's estimate visit (createAppointment makes the deal, then `scheduleDeal`; colour and
  details on `Deal.appointmentColor/Details`); the other types are `Appointment` rows on a contact. `appointmentCalendar` merges both
  for /appointments (Month / 3 Days) and the contact's Appointments tab. Confirmations only when ticked, via messaging.ts (templates
  appointment_email / appointment_sms), logged as OutboundMessage kind "appointment". Google copy: bulldog-gcal `syncAppointment`
  (crmItem "appointment:<id>"); conflicts.ts counts Appointment rows. Contact tabs: services/contact-tabs.ts +
  app/(crm)/customers/[id]/contact-tabs.tsx (Bulldog only). Seed and test reset clear the table.
- Drips (Phase 6 part 1, Bulldog): services/drips.ts + lib/auto-messages.ts (pure: AUTO_KINDS switches, OPT_OUTS, keywords, waits).
  `DripSequence` per board ("deal" | "pipeline" | "job") + stageKey (as automations; job = status), one `isDefault`; `DripStep` (waitMinutes
  from the card entering the stage, method email|sms|both); `DripEnrollment` + `DripSend` (one per step, due = entry + wait). `noteCardMoved`
  calls `dripCardMoved`; every remodel job status write calls `dripJobMoved(tx, jobId)` (keep it so in new code). The tick's
  `runDueDrips` re-checks company switch (`Company.autoOff`, services/auto-settings.ts), sequence/step active, card still in stage,
  opt-outs, texting hours; logs OutboundMessage kind "drip" with `customerId` (contact tabs) and `openedAt` (/o/<id> image). Contact
  opt-outs: Customer dripsOff / blastsOff / remindersOff / emailOptOut / emailSuppressed (+ smsOptOut); customer page /u/<customer>.<company>.<hmac>
  (`unsubscribeLink`). Settings -> Automatic messages lists AUTO_KINDS (add each new automatic message there). Seed and test reset clear the tables.
- Reminders (Phase 6 part 2, Bulldog): services/reminders.ts `runReminders` (tick, every 5 min, only 9 am-8 pm ET Mon-Sat): appointment /
  job / invoice reminders and review requests. Switch + timing per kind in `Company.autoConfig` (`autoConfig()` fills defaults; all off by
  default; drips stay on `autoOff`). `AutoMessageLog` (kind + recordId + key, unique) claims each message once. Templates *_reminder_* and
  review_request_* (`{review-button}` = Company.reviewUrl). Logged as OutboundMessage kind reminder / review_request with customerId.
- Blasts (Phase 6 part 3, Bulldog, owner): services/blasts.ts, /blasts. `Blast` (draft | scheduled | sending | sent | cancelled; `audience` = contact-list
  filters, matched with `customerWhere` from customers.ts) and `BlastRecipient` (one per contact + channel, made when sent/scheduled, so the
  list is fixed). The tick's `runBlasts` sends pending rows (claimed once), re-checking opt-outs (`blastsOff` etc.) and texting hours; logs
  OutboundMessage kind "blast" (recordId = blast id, customerId; `markOpened` counts drip + blast). Seed and test reset clear the tables.
- Chat (Phase 6 part 4, Bulldog office): services/chat.ts, /chat. `Message.companyId` null = Degree (text-inbox.ts filters `companyId IS NULL`;
  keep it so in Degree queries), Bulldog's id = its chat. `handleInbound` (messages.ts) sends texts whose Quo `to` is a remodel company's
  `textFrom` to `chatInbound`. The thread merges `Message` rows and `OutboundMessage` sms (drips, blasts, documents). `ChatRead` = office's
  read mark per contact + company. QUO_WEBHOOK_SECRET may be a comma list (one per Quo webhook).
- Job stages (Phase 7 part 1, Bulldog): lib/job-stages.ts (pure). Board columns = DripJobs' Project Accepted / Scheduled / Materials Pending
  / In Progress / Complete (+ On Hold, Estimating). Status still drives every rule; the three "scheduled" columns use `Job.jobStage` (set by
  `setJobColumn`), else start date (none = Accepted). Every status write must clear `jobStage` and call `dripJobMoved` (keep it so). Job drip
  stageKeys are columns (`jobColumn`). services/crews.ts: `Crew` (name + colour, owner, Settings -> Crews); `Job.crewId`; project manager =
  `Job.assignedToId` (`setJobTeam`). Seed and test reset clear crews.
- Jobs List (Phase 7 part 2, Bulldog): /jobs, lib/jobs-list.ts (pure: columns, views, `parseJobFilters`, `matchesJob` = the one filter rule for
  the list and the board) + services/jobs-list.ts; both read `remodelBoard` (`everything` adds cancelled + archived). `SavedView` kinds
  job_columns / job_filters. `dripJobMoved` also stamps `Job.stageKey` / `stageAt` / `startedAt` (first In Progress); `setWorkDates` corrects
  started / completed days. `Job.archivedAt` only hides the job from the board and list.
- Recurring jobs (Phase 7 part 3, Bulldog): lib/job-repeat.ts (pure) + services/recurring-jobs.ts; `RecurringJob` + `Job.recurringId`. The tick's
  `runRecurringJobs` makes each next service as its own job `leadDays` before its date, copied from the newest one; nothing is invoiced.
- Employees: `Worker.kind` "employee" = on payroll: approved at once, no invite/paperwork, never in unpaid work or crew payments. `logWork` adds
  `Company.laborBurdenBps` to their entries and freezes it on `WorkEntry.burdenBps`. Wide tables: give the `overflow-x-auto` box `relative`
  (hidden `sr-only` text inside otherwise widens the page on phones).
- Booking forms (Phase 8, Bulldog): lib/booking-form.ts (pure) + services/booking-forms.ts; `BookingForm` (owner; first = default, questions JSON),
  public go.<host>/book/<slug> (+ /privacy, /terms; framable anywhere) -> `submitAppointmentRequest`: contact (a known one is never changed), deal in
  estimate_requested, `AppointmentRequest` (`clientId` = idempotent), photos on the deal, the form's drip (`switchDealDrip`). /book alone is Degree's
  (booking.ts). Message kind "booking_link" (recordId = form id). Portal frame (2026-12-18, DripJobs layout): `portalFrameFor` (portal.ts; makes the customer's portal row on first open) + components/portal/portal-shell.tsx wrap /q, /i, /co, /u and /portal/<token>/{proposals,invoices,appointment,settings}; pills in lib/portal-status.ts; language = Google Translate widget (components/portal/language-picker.tsx).
- Metrics (Phase 9, Bulldog, owner): lib/metrics.ts (pure: periods, report columns + filters) + services/metrics.ts; /metrics and /metrics/reports
  (+ /export CSV). A sale = approved proposal or change order (approval day) + sent invoice for a job that never had an approved proposal.
  Closing ratio = proposals sent in the period that were approved, whenever. Nothing is stored; /reports (money, owed, profit) is separate.
- Company information + products (Phase 9): services/company-info.ts (Settings -> Company, Bulldog card; license on PDFs via `docCompany`,
  `showTaxReg`, `remitTo` = billing address else the company's). services/catalog.ts = the Products page (filters, bulk, categories are just the
  text on `CatalogItem.category`; `catalogCategoryValue` keeps one spelling). `saveCatalogItem` stays in quotes.ts.
- App settings (Phase 9, Bulldog): `Company.appSettings` JSON, read only through `appSettings()` (lib/app-settings.ts, pure) or `appSettingsOf`
  (services/app-settings.ts; writes lock the company row). Event types are text on `Appointment.type` / `Deal.appointmentType`: use the owner's
  list, never `APPOINTMENT_TYPES` (that's only the starting list). `contactKind` may be an owner's own type (`contactKindLabel`). `incomingDefaults` =
  people for booking-form leads. `LeadSourceName.internal` = never shown to customers. services/profile.ts = My profile (signature goes into
  `composeMessage`; `googleAppointments` / `googleJobs` checked in bulldog-gcal). `User.duties` (lib/staff-duties.ts): only job_costing grants access (`seesJobCosting`).
- Line extras (2026-12-15, Bulldog): `QuoteItem.fileIds` = which of the proposal's `QuoteFile`s show on that line (`setItemFiles`, `addQuoteFile(…, { itemId })`; works
  after approval; a file on a line is public on /q even when not `shared`). `CALCULATORS` / `calculatedQty` (lib/quote-math.ts). services/item-writer.ts = "Write with AI"
  (suggestion only). `requestQuoteChanges` also works on approved proposals (`changeRequestsFor` lists them for the office); change orders can be signed on /q
  (`openChangeOrders`). Invoices: `InvoiceFile` (`shared`), `companyNote` (office only), `quantityOnly` (hides line prices on the page and PDF).
- Offline payments + schedule (2026-12-15, Bulldog): `requestOfflinePayment` (customer's "I'll pay another way" on /i) sets `Invoice.offlineRequestedAt/offlineNote`; the view's
  `offlineRequested` ends by itself once a later payment is recorded. `paymentSchedule` = the approved proposal's payments and the invoice each is on. `createAppointment`'s
  `drip`: "" = the stage's usual, "none", or a sequence id. Job card menu: app/(crm)/jobs/board/card-menu.tsx (reuses `composeMessage`).
- Customer messages (2026-12-15, Bulldog): `tellCustomer` (appointments.ts) = ticks on the appointment change forms (`moved` picks the re-scheduled wording). Message kinds
  `job_scheduled` / `job_rescheduled` (recordId = job) and `quote_updated` (recordId = quote; sending it resolves open pre-approval `QuoteChangeRequest`s via `resolveRequestsOnUpdate`). Change requests (2026-12-18, DripJobs): `QuoteChangeRequest` (pending | confirmed | resolved + `reply`, `afterApproval`); `answerChangeRequest` (Confirm / Resolve, emails the customer through messaging.ts); the customer sees a note + "See Your Change Requests" on /q (`customerChangeRequests`). Packages: `QuotePackage.recommended` (Mark as Recommended, one per proposal). `answerChangeRequestAction` redirects to ?answered=&mailed= so the office sees at once whether the customer was emailed. The customer's package/add-on picks on /q are kept in the browser (localStorage `proposal-choice:<base>`) until they approve. Online payments on a proposal's deposit invoice are saved `isDeposit`; the return note promises a receipt only when one was sent. `sendQuoteAuto` (reminders.ts) answers an event
  right away, not on the tick: AUTO_KINDS `change_request_replies` and `financing_updates` (approved + funded = one message). A `card` has no padding of its own: add `p-4`.
- PDF options (2026-12-15, Bulldog): `docStyle.color` (`docAccent` in lib/server/doc-company.ts; every print page uses it) and `docStyle.workOrder`
  (`WORK_ORDER_SHOW`), applied in `buildWorkOrder`; the crew link always drops customer details and job notes, whatever is switched on.
  `otherOpenInvoices` lists the customer's other unpaid invoices on the invoice PDF.
- Proposal terms: Settings -> Proposals for every proposal; `setQuoteTerms` gives one proposal its own (`Quote.customTerms`,
  kept when sent and copied by Duplicate); `effectiveTerms` on the view is what applies.
- Kathy job costs (2026-12-20): books-sync.ts also sends every job (`jobsFor`, ref `job:<id>`, before invoices; sales carry `job`). After each send
  `pullCosts` reads Kathy's cost lines (bills, card/bank, payroll hours) into `BooksCost` (read-only, replaced per job; nightly at most every 12 h;
  `refreshJobCosts` = the job's "Get costs from Kathy now"). `Company.costsFromBooks` (on while a key is saved): `costSums` counts BooksCost
  (materials / labor / rest), purchase orders ordered-not-received show as "on order", `addExpense` refuses, money report uses BooksCost.
  Customer payments stay entered only in the CRM. Seed and test reset clear the flag.
- Job costing: `Company.costingIncludesTax` (Settings -> Job costing, owner; Bulldog true, Degree false by migration). `costSums`
  subtracts `jobTaxCents` (signed Degree package, or approved proposal + accepted change orders) when false.
- Hosts: `CLIENT_HOST_OLD` (comma list) keeps earlier client hosts serving sent links; new links use `CLIENT_HOST`.
- Address + sign-in (2026-12-18): the CRM lives at bulldog.officecrewsuite.com. `APP_HOST_OLD` (comma list) 308s pages on earlier
  CRM hosts to `APP_HOST` but keeps serving /api, /mcp, /oauth, /.well-known there (`staysOnOldAppHost`); MCP tokens for the old
  /mcp resource stay valid (`isOurMcpResource`). Office Crew Suite sign-in (lib/suite.ts, app/suite/callback): the suite's one-time
  code is swapped for an Ed25519 token (`aud` "crm") that starts a normal Auth.js session (Credentials provider "suite"); needs the
  suite's "crm" grant (or master) AND an active staff row. Sign out also signs out of the suite. Google is still used for Calendar
  (/api/google/callback), not for sign-in, once SUITE_* is set.
- Bulldog calendars: services/company-calendars.ts (`CompanyCalendar`, owner, archived not deleted; `calendarIdFor`),
  google-calendars.ts (`User.googleCalendarIds` = extra Google calendars read as busy; `personEvents` reads main + those; the
  CRM writes only to the main one), conflicts.ts (`findConflicts`, warn only: actions return `{ conflicts }` unless force=1 and
  FormDialog offers "Save anyway"), bulldog-gcal.ts (one-way copy of `JobEvent` / deal appointments to the person's main
  calendar, `crmItem` = "jobEvent:<id>" / "deal:<id>", retried by the tick; CRM copies are skipped when reading busy time).
  Seed and test reset clear the table.
- Status page: separate project ~/degreecrm-status (Cloudflare Worker + D1, own admin password; never shares hosting, DB or
  auth with this app). This app only exposes `/api/health` (both hosts, `{ ok }`, DB ping) and pushes active logins' emails
  hourly (services/status-sync.ts, `STATUS_SYNC_URL` + `STATUS_SYNC_SECRET`; off when unset).
- services/discounts.ts: saved `Discount` per company (owner). `Quote.discountBps` (percent of the subtotal picked) wins over
  `discountCents` in `quoteTotals`; `setQuoteDiscount({ discountId })` copies a saved one. Seed and test reset clear the table.
- services/estimate-templates.ts (Degree): `EstimateTemplate.data` = `toEditInput` shape without tax; `startFromTemplate` =
  `createProposalDraft` + `saveProposal` (keeps add-on prices and schedule). Saving/renaming/deleting: runsService; any user starts.
- Degree board: `BOARD_VIEWS` (lib/stages.ts) split the columns; `Company.hiddenStages` (services/pipeline-columns.ts, owner)
  hides columns. The page works out the column list and passes it to `PipelineBoard`. Test reset and seed clear it.
- services/pipeline-stages.ts: the owner's own board columns (`PipelineStage`, board "lead" = Degree, "deal" = Bulldog), each after
  a built-in stage. `Lead.customStageId` / `Deal.customStageId` only place the card; `stage` keeps driving every rule. Every stage
  write clears it (`changeStage`, deals `setStage`, quotes.ts deal moves): keep it so in new code. Same-stage moves just clear it.
  Board column ids: the stage id or `c:<id>`. Seed and test reset clear the table.
- services/pipelines.ts (Bulldog only): the owner's own pipelines (`Pipeline`; stages are `PipelineStage` with board "pipeline",
  `after` = the built-in stage it is; its shown name is always that stage's label, each once per pipeline). A deal in one has `pipelineId`; `customStageId` places it, `stage` = the stage's
  `after` (every rule still reads `stage`); `pipelineColumn` places a deal whose column was cleared. /sales?pipeline=<id>.
- services/automations.ts (owner): "when a card enters <stage>, do <actions>" (`Automation`, actions in lib/automation-actions.ts,
  pure). Every lead/deal stage or column write must call `noteCardMoved(tx, card)` inside its transaction (writes a
  "card_moved" outbox event only if something watches) and `flushOutboxSoon()` after. `AutomationRun` = one step; the tick runs
  due ones. Waiting steps re-check the card is still there; chains stop at depth 3. MCP tools in lib/mcp/workflow-tools.ts
  (saved = live). Seed and test reset clear the tables. Owner finds them on /automations (menu) and on /sales ("+ New pipeline",
  "Edit stages", "+ Automation"); Settings has the same editors.
- services/photos.ts (both companies, everyone signed in): site photos (`Photo`), CompanyCam style. Category estimate (Degree
  lead or Bulldog deal), project (a job) or uncategorized; a photo whose record was deleted counts as uncategorized. Scope:
  owner all, office their companies, techs Degree leads/jobs they're on + their own photos (`photoScope`). The phone saves each
  shot in IndexedDB first (lib/client/photo-queue.ts) and `PhotoOutbox` (in the CRM layout) uploads it to POST /photos/upload
  (header x-photo-upload: 1); `clientId` makes retries idempotent. Blobs: ~1800px photo + ~400px thumb, streamed by
  /photos/[id]/image. Pages: /photos (tabs), /photos/take, /photos/[id]; `RecordPhotos` on lead, deal, job and visit pages.
  /photos installs on a phone as "Job Photos" (public/photos.webmanifest, purple camera icon, opens on /photos/take).
- services/plans.ts (Degree only): a term is 12 months; `termSchedule` creates its visits and bills up front. Booking a plan
  visit creates a lead; the tick closes it once a visit on that lead is done. Plan payments are records, nothing is charged.
- services/text-inbox.ts (Degree only): conversations over `Message`. Unread = inbound after `Customer.textsReadAt`, shared by the office.
- services/reports.ts (owner only): worked out from the records each time, nothing stored. Dates are Eastern days. Sales follow the
  leads that came in during the range. `costSums` (work.ts) is the one place job profit is calculated.
- `scripts/release.sh` runs every check, then pushes the branch to main (production).
- Roles: `isOwner` = settings, price book, tax, terms, texts, full SSN/bank numbers, crew payments, deletes. `runsService` = owner
  or office staff who work in Degree: leads, visits, jobs, customer money. `canWorkIn(companyId)` = one company. Office staff never
  get leads or visits (`listFieldStaff`). Settings -> Team (users.ts `addStaff` / `updateStaff`).

## Commands

```bash
npm run db:local      # local Postgres on :54329 (embedded-postgres, data in .pgdata/). Keep it running.
npm run db:migrate    # prisma migrate dev (create + apply a migration)
npm run seed          # reset + demo data (owner = OWNER_EMAIL, techs tech1@/tech2@example.com)
npm run dev           # http://localhost:3000 (client host: http://go.localhost:3000)
npm run worker        # scheduler loop (follow-up after 24 h, lost after 60 d idle, outbox)
npm run lint && npm run typecheck && npm test && npm run test:e2e
```

`.env.local` (from `vercel link` / `vercel env pull`) overrides `.env` in Next.js. Never keep Neon `DATABASE_URL`/`PG*`/`POSTGRES_*` in it: the Vercel development env points at the production database.

Local sign-in without Google: set `E2E_AUTH=1` in `.env`, then use the test login on /login with an allowed email.
`npm test` and `npm run test:e2e` use the `degreecrm_test` database and wipe it.

## Environment variables

See `.env.example` for all of them with comments. Required in production: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`,
`APP_HOST`, `CLIENT_HOST`, `APP_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `OWNER_EMAIL`,
`ALLOWED_EMAILS`, `DATA_ENCRYPTION_KEY`, `CRON_SECRET`, `DISCORD_SERVICE_WEBHOOK_URL`, `INTAKE_ALLOWED_ORIGINS`.
Phase 2: `ANTHROPIC_API_KEY` (+ optional `ANTHROPIC_MODEL`), `BLOB_READ_WRITE_TOKEN`, `QUO_API_KEY`, `QUO_INBOX_ID`,
`GOOGLE_MAPS_API_KEY` (server, Geocoding) and `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (browser, Places).
Optional: `TURNSTILE_SECRET_KEY`, `INTAKE_WEBHOOK_SECRET`, `RENTCAST_API_KEY` (tech brief property facts). Never set `E2E_AUTH` or `AI_MOCK` in production.

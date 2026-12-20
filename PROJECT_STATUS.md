# Project status (2026-12-12)

**Goal:** one master CRM for Degree of Comfort (service) and Bulldog Remodel Group (remodeling), with Housecall Pro-type
features built independently. Research and gap analysis: `~/bulldog-degree-crm/docs/housecallpro/`.

**Release:** `main` deploys to production. The owner authorized building these features and putting them live (2026-12-12).
Run every check first; never push `feature/master-crm` on its own (a preview build would run migrations).

## Owner decisions
- 2026-12-12: this app is the base; Bulldog's crew onboarding, jobs and purchase orders move in here.
- Purchase orders are internal only. Degree estimates always have three options. Techs see only Today + Calendar.

## Live
- Companies + header switcher; Bulldog jobs (BRG-1001...); purchase orders for both companies.
- Next.js 16.4.0 -> 16.5.1 (critical advisories GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr) and `npm audit fix`.
- tests/dispatch-flow.test.ts pins the date (its November bookings had passed).

- Crew onboarding for both companies: private link, W-9, photo ID, agreement, pay details, review, files, PDFs.
  Bulldog's texting number has to be added in Settings; until then the office copies the link.
- Job checklists + saved checklists, crew work logs, other costs, job costing (both companies), Pay page, 1099 totals.
- Bulldog invoices: percent-of-contract lines, private customer page + PDF, texts/reminders, payments, contract balance.
- Office staff logins, per company, managed in Settings -> Team (also turns people's sign-in off).
- Customers (both companies): search, tags, other contacts, addresses, equipment, history, do-not-service block.
- Texts (Degree): one shared inbox with unread counts; opening a thread or its lead marks it read for the whole office.
- Customer import from a CSV file (owner only): preview first, people already on file are left alone.
- Reports (owner only, both companies): money in and out, owed, job profit, sales, visits, spreadsheet downloads.
- Service plans (Degree): plan types, yearly visits booked as leads, bills recorded as paid, renewals.
- New look modeled on field-service apps (owner asked for it to look like Housecall Pro, 2026-12-12): white left menu with
  icons, blue Create menu, Search records across customers/leads/jobs, blue pill buttons, Inter font, bigger titles.
  Layout only; no Housecall Pro logos, artwork or code.
- Home page (office landing, both companies): today's visits, new requests, estimates waiting, money owed (owner),
  open jobs / POs (Bulldog). Company switch lands on Home.
- Degree job page: step row Schedule -> On my way -> Start -> Finish -> Invoice -> Pay with times and on-job minutes;
  the office can press the next step (texting the customer is a box, off by default). Customer page: Summary card with
  lifetime value and outstanding balance across both companies. Modeled on a walk-through of the Housecall Pro trial
  with a made-up customer (nothing sent or charged).
- Bulldog job page: step row Estimating -> Scheduled -> In progress -> Completed -> Invoiced -> Paid, stamped from the
  status history; the next status can be pressed (setRemodelStatus).
- Customer page tabs: Profile / Jobs and leads / Service plans (Degree) / Activity (?tab=).
- Degree jobs list: table with status filters (Open, Unscheduled, Scheduled, In progress, Finished not paid, Paid, All),
  search, next visit, tech, total and still owed. Bulldog's list already had this.
- Settings: its own left menu (?section=company|team|crew|invoices|taxes|terms|notifications|connections, plus
  /settings/texts); one section per page. Non-owners see only Connections.
- Bulldog look (owner asked for DripJobs-like, 2026-12-13): red accent since 2026-12-14 ([data-theme="remodel"] in globals.css),
  titled menu groups Sales / Jobs / Documents / Team, Jobs pipeline board at /jobs/board (status columns, balance,
  dates, materials still to come, "Move to"), customer page money cards (open balance, lifetime revenue, unpaid
  invoices) and pill tabs. Layout only; no DripJobs logo, art or code. Degree keeps the Housecall Pro look.
  Round 2 (compared screen by screen): Bulldog frame = full-width top bar (switcher, pill search, user menu with Sign out),
  menu under it with the company name, dark Settings bar, white pages, Montserrat headings, #685ae8. Contacts = "Contact
  List" table (Customer/Email/Phone/Type/Source/Address) with search + Source filter, owner CSV export
  (/customers/export). Contact page = Information (Personal Information + Addresses cards) / Jobs / Notes tabs. Job page
  = left panel (contact information, job info, costs) + right "Current stage" with Move, step row and pill tabs
  (?tab=invoices|pos|checklist|crew|costs|notes). Invoices = 4 stat cards + table with View. Board cards = source,
  invoice link, dates, initials, "Updated X ago", "Total revenue" footers. Lead source is read from the notes line
  "Lead source: X" (lib/customer-source.ts). Not built yet: a Bulldog sales pipeline / proposals (DripJobs' leads and
  deals), appointments, tasks, chat.
- Bulldog Sales pipeline (owner said yes 2026-12-13): `Deal` model (services/deals.ts, lib/deal-stages.ts), separate from
  Degree's Lead so no Degree text/stage/QuickBooks step can fire. DripJobs' 8 stages + won. /sales board (New Lead, Move,
  Schedule), /sales/[id] (contact panel, appointment, Create estimate = linked Estimating job, "Won: make it a job" =
  estimate -> Scheduled or a new job at the deal's value). Estimates on open deals stay off the jobs board. Nothing is
  texted. DripJobs copy file now carries `deals` (49, $65,739.28, matches DripJobs) and texts as customer notes.
- Bulldog proposals (owner asked 2026-12-13 for DripJobs-style proposals + customer view): `Quote` + QuoteItem/Package/
  Section/Milestone/File, QuoteTemplate, QuoteSectionTemplate, CatalogItem (services/quotes.ts, lib/quote-math.ts).
  Builder /quotes/[id] (line items from Products/Services, optional add-ons, text lines, packages with typed or summed
  price, discount, tax, deposit + payment schedule, display toggles, custom sections, notes, files, activity log, save as
  template, duplicate, archive, approve without signature). List /quotes, /quotes/templates, /quotes/products, Settings ->
  Proposals (terms, default tax/deposit/expiry). Customer page go.<host>/q/<token> (+ /pdf, /files, /signature): pick a
  package and add-ons, approve with drawn/typed e-signature, decline (if allowed), request changes. Approval: job ->
  Scheduled at the approved total, its deal -> Won, a DRAFT deposit invoice. Nothing is charged; nothing is texted unless
  the office presses "Text link". Deal page "Create proposal"; job page Proposals tab. Built from a read-only look at
  DripJobs' builder and customer page (layout only, no DripJobs art or code).
  Lines may have negative prices (promo/credit lines, as DripJobs uses). The DripJobs copy file now carries `quotes`
  (15 proposals, 68 lines, 9 packages; totals match DripJobs) + `quoteTerms`: approved ones are stored approved
  (signatureMethod "dripjobs") with NO approval effects (no invoice, job/deal untouched); terms fill Settings only if
  empty.
- Bulldog change orders (DripJobs-style, 2026-12-13): `ChangeOrder` + ChangeOrderItem (services/change-orders.ts,
  totals = `changeOrderTotals` in lib/quote-math.ts). Only on an ACCEPTED proposal (approved proposals never change).
  Statuses Pending(draft)/Sent/Accepted/Cancelled. /change-orders list (Jobs menu), /change-orders/[id] builder, customer
  link go.<host>/co/<token> (sign to approve), "Mark as accepted" (staff), "Declined options -> Add To Change Order" on
  the proposal, "Draft an invoice for it" (once). Accepting raises job.totalCents by its total; nothing else moves.
  Lines may be credits. DripJobs copy file carries each proposal's `changeOrders` (5; accepted ones don't raise the
  job total again: DripJobs' total already has them).
- Bulldog Job Schedule (/schedule, menu Jobs -> Job schedule): Month and 3 Days views, prev/Today/next, filters All Crews /
  All Users / All Event Types (in the address, so a view can be bookmarked), Holidays toggle, "Needs scheduling" list (sold
  jobs with nothing on the schedule), "+ Add to schedule". Each job has a Schedule tab (add, edit, remove). Event types:
  crew work, inspection, delivery, meeting, other; crew from Crew, one office person in charge. Never texts anyone.
- Bulldog job labels (DripJobs' 23 usual labels offered once in Settings -> Job labels), Attachments tab on jobs, and a
  printable crew Work order (no prices). Proposal files are now capped at 4 MB to match the upload limit (was 15 MB, which
  failed above 4 MB with a vague error).
- Customer proposal page (go./q/<token>) lists the proposal's sent and accepted change orders with links, and the project
  total (approved proposal + approved changes). Each change-order page links back to its proposal. Signing windows now close
  after a successful signature (before, the "Approved" message sat behind the open window).
- Bulldog Tasks (/tasks, menu Sales -> Tasks): to-dos grouped Overdue / Today / Coming up / No due date, My tasks (mine +
  anyone's) or Everyone's, Done list; Tasks tabs on deals and jobs; adding/finishing one notes it in the deal's/job's history.
- Bulldog Appointments (/appointments: deals with an appointment, coming up / past 60 days, by day) and Work orders
  (/work-orders: live jobs, soonest next scheduled day first, crew, link to each printable work order).
- Bulldog Home: today's job-schedule days and deal appointments, tasks due (mine + anyone's), and the Open jobs tile now
  counts all open jobs (it stopped at 8 before).
- Card labels: the same labels go on deals (deal page + sales pipeline cards); Settings section renamed "Card labels (Bulldog)".
- Bulldog Job costing (/job-costing, owner): live jobs + jobs finished in the last 90 days, price vs materials / crew /
  other costs so far, profit and margin, worst first, materials over budget in red. Uses `costSums`. Open question: Bulldog
  job prices include sales tax from the proposal, so margin here is on the price with tax.
- Bulldog customer portal: Customers -> a customer -> "Make portal link" (copy and share; nothing is sent). go./portal/<token>
  lists that customer's sent proposals, change orders and invoices with status, amounts, what needs their answer and the
  balance due, each linking to its own page. "Turn off link" kills it (new link = new token). services/portal.ts.
  2026-12-18: rebuilt to match DripJobs' customer portal. Every page a customer opens (proposal, invoice, change order,
  email settings) has the portal frame: language picker (Google Translate), phone, left menu (My Proposals, My Invoices,
  Request Appointment, Email Settings, Visit Website, Reviews, Follow us). The first document a customer opens makes their
  portal link by itself. Proposal, invoice and change-order pages follow DripJobs' layout section by section.
- Bulldog Activity (/activity): every logged entry on the company's deals and jobs, by day, filter by kind (notes, deals,
  proposals, change orders, jobs and schedule, invoices, tasks) and person, "Show older" paging. services/activity-feed.ts.
- Degree calendar: "+ New event" for non-job events (meetings, training, time off): name, date, start/end, who, location,
  note. Shown in light blue on each person's calendar ("Other events" filter); click to edit or delete. Nothing is texted
  or sent to Google. services/calendar-events.ts.
- Vendors (/vendors, "By vendor" on Purchase orders, per company): spend per vendor from purchase orders (not cancelled)
  and other job costs, open orders, unpaid, last date; names matched ignoring case. No separate vendor records (PUR-02 partial).
- Degree lead labels: Settings -> Card labels now has a Degree section; the office tags leads on the lead page; labels
  show on Degree's pipeline cards (LED-01 tags). The seed now clears labels and calendar events (test data was leaking).
- Time clock (EMP-03): Clock in / Clock out on Today and on Timesheets (menu: Degree Team, Bulldog Team). Timesheets: the week
  by person and day, entries, CSV download; the owner fixes a missed clock-out or adds an entry. Techs reach it from Today
  ("My hours"). No pay runs from it yet.
- Price book tools (PRB-01, owner, on /pricebook): Download CSV (every item, inactive too); Import CSV (same columns; matches
  by SKU, else name + trade; shows new / changed / problem rows before Apply); Change prices (percent up or down by trade and
  category, rounded to cents or dollars; preview first). Sent proposals keep their prices.
- Job templates (JOB-05, Bulldog): a saved checklist (Jobs -> Saved checklists) can also hold a job name, notes, materials
  budget and labels. New job -> "Start from a template" fills those in; creating the job adds the items and labels.
- Monthly goals (RPT-02, owner, per company): "Set goals" on Home (collected and sold each month); Home shows this month
  so far with a bar and an even-pace mark; Reports -> Monthly goals shows the last six months. Collected = Money in; sold =
  Degree estimates signed (pre-tax), Bulldog proposals + change orders accepted.
- Lead sources (LED-04, Settings -> Lead sources, owner, per company; "Add the usual sources" for a start): Degree leads get
  "Heard about us" (new lead + lead page; the sales report adds them up), Bulldog's deal Lead source offers them as you type.
  Rename carries over to the records; turning one off keeps it on them. Degree's old Source (phone/web form/Claude) stays.
- Alerts (COM-03, office and owner): a bell in the top bar counts what customers did since you last looked (web and booking
  requests, estimates/proposals/change orders opened, signed, declined, change requests, deposits and payments); /alerts lists
  the latest 50 with links. Read from Activity rows with no staff user; per-person `alertsSeenAt`. Nothing is sent.
- Degree Activity (SET-02 audit history): /activity now works for Degree too (menu: after Texts), over leads and service jobs,
  with Degree groups (leads and stages, estimates, visits, jobs and payments, texts) and every staff member, techs included.
- Custom fields (JOB-07, owner): Settings -> Custom fields adds fields per company (text, number, date, yes/no, pick from a
  list) to customers, jobs and Degree leads or Bulldog deals. The office fills them in under "More details" on the record.
  Fields can be renamed or turned off (values are kept); type and record can't change.
- Recurring jobs (JOB-03): Bulldog schedule items can repeat (every day, weekday, week, 2 weeks, month, 3/6 months, year,
  up to a year and 100 items); edits change one, "Remove this and later" drops the rest. Degree customers get Recurring work
  (Service plans tab): the same job every week to every year, with or without an end; due visits list on Service plans,
  "Book it" starts a lead, Skip / Mark done / Stop. Nothing is texted or charged until a visit is booked from the lead.
- Discounts (PRB-03): Settings -> Discounts (Bulldog) saves named discounts, a percent or a dollar amount. A proposal's
  discount can be picked from them or typed in, in dollars or as a percent of the subtotal (follows what the customer picks;
  shown as "Name (10%)" on the proposal, customer page and PDF). The pick is copied, so later edits never change a proposal.
  Degree estimates keep their typed package prices.
- Estimate templates (EST-04, Degree): "Save as template" on any estimate (name + category) keeps its three packages, prices,
  add-ons, assumptions/exclusions and payment schedule (not tax). The lead's New proposal page has "Start from a template"
  (this trade first); Price book -> Estimate templates lists them by category to rename or delete.
- Pipeline columns (PIP-01, Degree): the board has All / Requests / Estimates / Jobs views (?view=), and the owner hides
  unused columns in Settings -> Pipeline columns ("New request" always shows). Hiding never moves a lead; the board offers
  "Show hidden columns (N leads)" when leads sit in one. Columns of your own (2026-12-14): the owner adds columns after any built-in stage on both boards; a card in one keeps its stage, so texts and moves are unchanged.
- Look: Hallmark "Terrazzo" restyle (2026-12-13): warm paper, ink controls, square corners, Onest/Syne/JetBrains Mono; Bulldog
  is red (was purple) + Montserrat heads. Layouts and wiring unchanged. Middle-dot meta lines are now commas (six that tests
  check are kept); red/green/amber are remapped to the theme's error/success/ochre.
- Customer import also reads Lead Source (kept in notes) and Created Date (customer since).
- Settings -> Copy from DripJobs (owner, services/dripjobs-import.ts): one JSON file ("dripjobs-export-1") built from
  DripJobs' own exports and pages (read only) -> customers (+address, lead source, since), customer notes, Bulldog jobs
  (signed jobs, open proposals as Estimating, rejected as Cancelled), invoices with lines, payments. Preview first; every
  row keeps its DripJobs id in `importRef` (unique) so a second run adds nothing. Matches existing customers by phone/email.
  Real file trial (2026-12-13, test DB): 53 customers, 117 notes, 15 jobs, 12 invoices, 14 payments, $61,244.14 received,
  $97,818.21 owed, matching DripJobs. The owner runs it in the live app.
- Bulldog calendars (2026-12-14, owner: named calendars + Google + several Google calendars; warn but allow; check sales
  appointments, crew, Degree visits and Google busy time). Settings -> Calendars (Bulldog) names calendars with colours;
  schedule items and sales appointments go on one; the Job Schedule switches each on/off and now shows appointments.
  Appointments have a length and a salesperson. Saving checks for double booking (same salesperson / person in charge / crew
  member against appointments, schedule items, Degree visits and meetings, and Google busy time) and offers "Save anyway".
  The person in charge / salesperson gets a one-way copy in their main Google Calendar. Settings -> Connections lets each
  person tick extra Google calendars to count as busy. Needs the calendar.calendarlist.readonly scope on the Google
  consent screen; people connected before must connect again to pick calendars.

- Status page (2026-12-14, owner: Cloudflare, emails to subscribers + CRM logins): ~/degreecrm-status. The CRM side here is
  `/api/health` and the hourly login-email push. Not deployed yet: Cloudflare account, DNS, Resend sender and secrets are
  the owner's steps (README there).

- Own pipelines and automations (2026-12-14, owner: new pipelines, trigger "card enters a stage", actions text/email the
  customer, task, move/label, alert the team; MCP saves go live immediately). Settings -> Pipelines (Bulldog): extra sales
  boards, each stage is one of the built-in stages (picked from a list, named the same, each once); tabs on the Sales page; a deal can switch pipelines. Settings ->
  Automations (both companies): when a card enters a stage, steps with optional waits; recent runs listed. Texts 9am-8pm ET
  Mon-Sat with "Reply STOP"; waiting steps are skipped once the card leaves; card moves chain at most 3 deep. Bulldog texts
  need its texting number (Settings -> Crew paperwork); Discord alerts are Degree-only. Degree has no extra pipelines yet
  (its leads aren't deals); it gets automations on its lead board. MCP: get_automation_options, list/save/archive_pipeline,
  list/save_automation, set_automation_active, delete_automation (owner saves; techs don't get them).
  Owner couldn't find it (only in Settings): now the Sales page has "+ New pipeline" / "Edit stages" / "+ Automation" and the
  menu has Automations (owner).

- Site photos (2026-12-14, owner: CompanyCam-style, iPhone + Android): home-screen web app "Job Photos" (no store fees; owner chose
  it over native apps), both companies, everyone signed in (techs: their work). Categories Estimate / Project / Uncategorized;
  photos wait on the phone without signal and upload later. /photos, /photos/take, Photos section on lead/deal/job/visit pages.
  Later ideas, not built: GPS/address auto-pick, drawing on photos, before/after pairs, sharing a photo page with the customer.
- Bulldog document PDFs (2026-12-14): invoices and proposals print from designed pages (/print/invoice, /print/quote) with the
  company logo, address, accent colour, line details, totals, payments, how to pay, terms and the approval. Logo + address per
  company in Settings -> Invoices. Invoice lines have optional details (scope text). The DripJobs copy fills them from the
  matching proposal / change order line. The owner still has to run Settings -> Copy from DripJobs (invoices + change orders
  are in ~/Downloads/dripjobs-import.json; nothing was copied to production yet).
- Hand test (2026-12-19): a new customer -> proposal with packages, add-on, tax -> change request answered -> approved and signed ->
  deposit invoice paid in part by card, plus a rejected copy, desktop and phone. Fixed what it found: picks lost on reload, $0.00 on
  the builder's package cards, no word to the office when a change-request answer wasn't emailed, card/ACH ticks that did nothing
  while off company-wide, the pay box accepting too much / $0, a promised receipt that wasn't sent, deposit payments not marked as
  deposits, the deposit badge on rejected proposals, the preview's bottom bar over the CRM menu, and two out-of-date help texts.
- Job attachments up to 10 MB (2026-12-20, as DripJobs): on Vercel the browser sends each file straight to private Blob.
- Kathy job costs (2026-12-20, owner's plan): money out is entered only in Admin Kathy with the job; the CRM sends its jobs to Kathy and
  reads each job's costs back nightly (plus "Get costs from Kathy now" on the job). Customer payments stay in the CRM only. With a key
  saved, the CRM's Add cost is off and its purchase orders show as "on order".

## Next
0. TODO (owner parked it 2026-12-14): deploy the status page (~/degreecrm-status/README.md checklist: Cloudflare account, DNS, Resend sender, secrets, Vercel STATUS_SYNC_*).
3. Bulldog's live data stays in the old app: the owner declined copying it (2026-12-12).
4. The rest of gap-analysis.md. Owner answers 2026-12-14: customer pages on customer.<domain> (Vercel domain + CLIENT_HOST change waits for approval), review request editable/on-off, keep Unknown Lead / Zap Test deals, terms per proposal, job-costing tax setting, no overdue reminders, Bulldog red, Hallmark in degreecrm + flying-pig, own pipeline columns.

## Open
- npm audit still lists 7 high (transitive: prisma tooling, @vercel/blob -> zod); fixing needs breaking changes.
- Housecall Pro discovery is partial; see discovery-progress.md there.

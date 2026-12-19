# DripJobs parity (Bulldog Remodel Group)

Goal (owner, 2026-12-14): Bulldog's side of this CRM matches DripJobs feature for feature, so DripJobs can be cancelled.
We match features, screens and the customer journey. We do not copy DripJobs' code, logo or artwork.

Audit: DripJobs was read on 2026-12-14 in the owner's signed-in browser, read-only (page loads only; nothing clicked
that saves, sends, signs or pays). Customer pages were opened as the office preview (`track=false`).
"We have" was checked against the code on the same day.

Status: **have** = works end to end · **partial** = some of it · **missing** = not built.
A row only becomes **have** when it works in the app, has a test, and was compared side by side with DripJobs.
Side-by-side screenshots are kept outside the repo (they show real customers).

Outside account / decision needed: marked **[account]** or **[decision]**.

---

## A. Proposals (builder, office side)

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| A1 | Line items | Product/service, qty, price, subtotal, tax, total per line; drag to reorder; duplicate line; attachments per line | Lines with qty/price/taxable; Price / Subtotal / Tax / Total columns; drag a line by its handle (or the arrows); text lines, credits; duplicate line; attachments per line from one shared set of files, also after approval, shown under the line on the customer page (2026-12-15). Photos and PDFs up to 4 MB (DripJobs: pictures up to 10 MB), no drag-and-drop upload box. `tests/proposal-gaps.test.ts`, `e2e/proposal-gaps.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| A2 | Item details | Item type (product/service), description-only line, measurements (length, width, height, rise, run), tax rate per item, "Save as new product/service" | Item type on lines and in the product list; description-only line; Calculator like DripJobs (area, volume, pitch ratio) fills the quantity and keeps the measurements under the line; Save as product. DripJobs' "tax rate per item" is a locked field showing the proposal's rate, so ours shows that rate next to Taxable (2026-12-15). Same tests as A1. Compared with DripJobs (screenshots, private) | have |
| A3 | AI item description | "Generate with AI" writes the item description | "Write with AI" in the line dialog (proposals and change orders): rough notes in, a suggested name + description to use or discard; never prices (2026-12-15). Tests use a stand-in for the AI; DripJobs' own wording was not seen (Generate not pressed). Same tests as A1 | have |
| A4 | Add Multiple | Add several catalog items at once | Add Multiple: search, tick, quantity each, package, optional (2026-12-14) | have |
| A5 | Optional items | Add Optional; customer ticks them | Optional add-ons | have |
| A6 | Packages | Name, description, manual price or summed, tax on manual price, tax preview, items per package, customer picks, "Mark as Recommended" badge | Same; Mark as Recommended on the builder's package card (one per proposal, `QuotePackage.recommended`), badge on the customer's card (2026-12-18) | have |
| A7 | Areas | "Areas + Optional Areas" (rooms/areas with their own items; tied to Production Rates) | Not needed: areas belong to Production Rates, DripJobs' $99/month painting add-on, which Bulldog doesn't have (checked 2026-12-15). Custom sections cover headings | not needed |
| A8 | Discount | Quick 5/10/15/20%, amount, note | Saved or typed, $ or % | have |
| A9 | Deposit | % or $ | % or a fixed $ amount, never more than the total (2026-12-14) | have |
| A10 | Payment schedule | Named payments in $ or %; show schedule / show % toggles | Each payment in % or $; fixed ones come out of what's left; toggles (2026-12-14) | have |
| A11 | Tax rate per proposal | Editable | Editable | have |
| A12 | Display toggles | Qty only, hide bottom total, hide top deposit, hide bottom deposit, allow reject, allow change requests | Same | have |
| A13 | Countersign | Toggle + signatory; company default signatory | Countersign switch + who signs (builder Settings tab), Countersign button after approval, printed on the PDF; company default in Settings -> Proposal page | have (2026-12-14) |
| A14 | Deposit payment options | Accept card, waive card fee, accept ACH, waive ACH fee, allow alternative payment | Proposal Totals -> "How the customer can pay the deposit": card, waive card fee, ACH, waive ACH fee, alternative payment, or the Settings defaults (2026-12-14) | have (2026-12-14; Stripe test keys needed to try it for real) |
| A15 | Financing widget | Acorn "From $X/month" on proposal; Financing list with application status | Settings -> Payments -> Financing: widget on/off, Bulldog's Acorn link, example APR + months for "From $X/month" (labeled an estimate); per-proposal on/off; Financing list (menu) = who opened it + Acorn's emailed status, matched to the job (2026-12-14) | have (2026-12-14; needs Bulldog's Acorn link and its status emails forwarded) |
| A16 | Expiration date | Per proposal | Per proposal + default days | have |
| A17 | Salesperson | Per proposal | Per proposal | have |
| A18 | Display name | Per proposal | Per proposal | have |
| A19 | Project address | Change per proposal | Project address per proposal: any of the customer's addresses or a new one; shown on the page and PDF (2026-12-14) | have |
| A20 | Language | Per proposal + company default (Google Translate) | None | missing **[decision: translation cost]** |
| A21 | Notes | Crew note, client note, company note | Same three | have |
| A22 | Attachments | Attachments tab | Files, share with customer | have |
| A23 | Video | Video tab | Video link (YouTube / Vimeo / Loom) in the builder; plays on the customer page; link on the PDF | have (2026-12-14) |
| A24 | Custom sections | Custom Sections tab + section templates | Same | have |
| A25 | Booking form tab | Link a booking form to the proposal | Booking form tab on the proposal: the answers the customer sent, or "none" (DripJobs' tab does only this); their photos are on the deal (2026-12-15). `e2e/booking-forms.spec.ts`. Compared with DripJobs (empty tab only) | have |
| A26 | Activity log | Load activity log | Activity on the proposal | have |
| A27 | Actions | Re-send, duplicate, archive, delete, approve without signature | Same; proposals go out by email or text from the builder, now or later, or as a copied link. Test mode until the owner presses Go live (rechecked 2026-12-15) | have |
| A28 | Work order from proposal | View/send/copy work order, **secret work order** (no prices), download work order PDF | Printable work order (print to PDF); secret crew link go.…/wo/<token> without prices, customer name/phone or job notes, which the office copies, emails, texts or turns off (rechecked 2026-12-15) | have |
| A29 | Proposal templates | New/edit/duplicate, active/default, deposit columns, custom section templates | Templates + section templates | have |
| A30 | Proposals list | Status filter, columns, new from template | List with filters | have |

## B. Proposal: what the customer sees

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| B1 | Proposal page layout | Hero image, header facts, prepared for / location / company, trust builders, package cards with "View details", optional add-ons, Your Investment, terms | Banner picture, logo, header facts, prepared for / location / company, trust builders, about us, packages, add-ons, Your Investment, terms, website/social/review links | have (2026-12-14; "View details", Approve & Pay and the DripJobs portal frame 2026-12-18) |
| B2 | Section order | Owner drags sections (trust, notes, about, details, packages, line items, areas, media, custom, video) | Settings -> Proposal page: owner orders trust, note, about, packages, line items, photos, custom sections, video, documents | have (2026-12-14) |
| B3 | Trust builders | 3 icons + title + text | Settings -> Proposal page: 3 icons + title + text | have (2026-12-14) |
| B4 | About us | Heading, body, photo | Heading, text, photo | have (2026-12-14) |
| B5 | Social proof banner | Projects completed, years, Google rating | Projects completed, years, rating | have (2026-12-14) |
| B6 | Company documents | Insurance, warranty, workers' comp, license, W-9, misc, custom categories | Settings -> Proposal page -> Company documents (insurance, warranty, workers' comp, license, W-9, other); customers open them from every proposal | have (2026-12-14) |
| B7 | Pick package + options | Yes | Yes | have |
| B8 | Approve & sign | Drawn signature, "OK - I Agree" | Drawn or typed | have |
| B9 | Approve & Pay | Pays deposit by card/ACH right after signing | After signing, "Pay your deposit" on the proposal link: Stripe Checkout by card / ACH (fee shown), or the alternative payment; the deposit invoice opens and the payment is recorded with a receipt (2026-12-14) | have (2026-12-14; Stripe test keys needed) |
| B10 | Reject with reason | Yes | Yes | have |
| B11 | Request changes | Message to the office | Yes | have |
| B12 | Change orders on the proposal page | Pending + accepted change orders, approve change order, "Create additional change request" | Pending change orders can be approved and signed on the proposal page; accepted ones add to the project total; "Ask for an additional change" after approval, which the office sees in the proposal's Change Orders box (2026-12-15). Same tests as A1 | have |
| B13 | Signed PDFs | Download signed proposal / signed change order PDF | Proposal PDF and change order PDF, both with signatures | have (2026-12-14) |
| B14 | Financing "Check my rate" | Acorn | "Check my rate" on the proposal link opens the Acorn link and tells the office (bell / notification "Financing") (2026-12-14) | have (2026-12-14) |
| B15 | Language picker | Customer picks language | None | missing **[decision]** |
| B16 | Portal menu | My proposals, My invoices, Request appointment, Email settings (unsubscribe), website, reviews, social links, call button | 2026-12-18: rebuilt from DripJobs' live portal. Every customer page (/q, /i, /co, /u, /portal/*) sits in the same frame (components/portal/portal-shell.tsx): top bar with company, Google Translate language picker and phone; left menu with logo, My Proposals, My Invoices, Request Appointment (prefilled booking form inside the portal), Email Settings (three switches), Visit Website, Reviews, Follow us. A customer's first opened document makes their portal link (`portalFrameFor`). `tests/booking-forms.test.ts`, `tests/portal-status.test.ts`, `e2e/portal-look.spec.ts` | have |
| B17 | View tracking | Proposal viewed → notification | Activity + alert bell | have |

## C. Proposal PDF

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| C1 | Layout | Title, customer left, logo centre, facts right (number, date, amount, job address), company block | Same layout: grey title, customer + company left, logo centre, facts right | have (2026-12-14) |
| C2 | Packages block | Bar heading, bordered card, "(Selected)", item table, package subtotal/tax/total | Packages bar, bordered card, (SELECTED), item table, subtotal / tax / package total | have (2026-12-14) |
| C3 | Line items table | Product/Service, Quantity, Price, Subtotal, Tax, Total | Product/Service, Quantity, Price, Subtotal, Tax, Total (columns per PDF options); options as "Option - name" with --- | have (2026-12-14) |
| C4 | Change orders in the proposal PDF | Each: number, status line, lines, totals, signature + date | Each sent/accepted change order: title, pending/accepted tag, lines, totals, sign and date | have (2026-12-14) |
| C5 | Proposal summary | Package, line item total, accepted change orders total, proposal total, deposit required | Package, line item total, discount, tax, accepted change orders total, Proposal Total pill, deposit required | have (2026-12-14) |
| C6 | Signature block | "Sign and date to accept" with signature + date (line when unsigned) | Sign and date to accept (lines when unsigned), countersign block | have (2026-12-14) |
| C7 | PDF options | Colour, font, logo size, footer size; proposal columns (note/qty/price/subtotal/tax), signature line, social links; invoice columns, open invoices, online pay URL; work order fields | Settings -> PDF options: main color (company color, blue, gray, sandstone), font (incl. Comic Sans), logo size, footer size; proposal columns, signature line, links; invoice columns (subtotal / tax / total when the invoice has a tax rate), pay online link, other open invoices, links; work order fields | done (2026-12-15), e2e/pdf-options.spec.ts. Differences: the proposal's note to the customer starts off on work orders (DripJobs' Public Note starts on) so crews don't suddenly see it; the crew's link never shows customer name, phone, customer fields or job notes. DripJobs' "Complete" switch is treated as our checklist (our reading, not verified) |
## D. Change orders

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| D1 | List | Status filter (pending/sent/accepted/cancelled), proposal, deal, total | List | have |
| D2 | Builder + customer approve | Yes | Yes | have |
| D3 | Customer can start a change request | "Create additional change request" from the portal | "Ask for an additional change" on the approved proposal, opened from the portal (2026-12-15). Same tests as A1 | have |
| D4 | Send by email/text | Templates "Change Order Email/SMS", "Accepted" emails | Email or text the change order from its template, now or later; once accepted, email or text the "Change Order Accepted" confirmation ({change-order-amount}, {invoice-number}) (2026-12-14) | have (2026-12-14) |
| D5 | Change order PDF | Signed PDF | Change order PDF (customer link and office), signed | have (2026-12-14) |
## E. Invoices & payments

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| E1 | Invoice list | Status (open, partially paid, paid, offline requested), amount filters, receive payment | Tiles, status filters, Amount / Paid / Balance with =, <, >, totals row, Actions: Export invoices (CSV of what's shown), View late invoices, Receive payment (pick the invoice). "Offline requested" (2026-12-15): the customer presses "I'll pay another way" on the invoice page, the office is alerted, and the filter lists it until a payment is recorded. DripJobs shows only the status, its flow was not seen, so the flow is our own design. Tested (invoices.test, small-gaps.test, invoice-list.spec, small-gaps.spec); list compared with DripJobs | have (2026-12-15) |
| E2 | New invoice | From a job, or new job + invoice in one step | From a job, or Invoices -> + New invoice: an open job, or a new customer + job (name, email, phone, address) and salesperson in one step, then the editor. Tested | done |
| E3 | Invoice items | Product, name, qty, price, tax rate per line, description | Description, details, qty, price, "Add from products", Taxable per line + invoice tax rate (or a typed tax amount). Tested (invoices.test, invoice-editor.spec) | done |
| E4 | Change invoice number / date / due date / address / salesperson | Yes | Dates in the editor; Details card edits number (unique), salesperson (company staff) and address (customer's addresses), also after payments. Shown on link + PDF. Tested | done |
| E5 | Late fee | $ or %, name, note | Apply late fee: fixed or % of what's owed, name, note; allowed after payments; removable unless paid into. Customer link + PDF list it. Tested | done |
| E6 | Invoice discount | Quick %, amount, name, note | Apply discount: remaining balance, quick 5/10/15/20%, linked % and amount, name, note; never more than owed. Tested; compared with DripJobs' dialog | done |
| E7 | Payment requests | Request part of the balance by email/text; cancel request | Invoice -> Payment requests: email or text a request for any amount up to the balance ({payment-request-amount}, DripJobs wording), now or later; cancel a scheduled one; "Mark as paid" records the payment for the amount asked (2026-12-14) | have (2026-12-14) |
| E8 | Payment schedule on invoice | Yes | Payment schedule card on a draft invoice: deposit, named payments and balance of the approved proposal, which invoice each is on, Add to put one on this invoice; percent-of-contract lines too. `tests/small-gaps.test.ts`, `e2e/small-gaps.spec.ts`. DripJobs has the heading hidden on Bulldog's account, so the behaviour is our own design | have (2026-12-15) |
| E9 | Receive payment | Date, amount, method, ref #, note, deposit flag, **receipt by email/text** | Date, amount, method, ref #, office note, Deposit payment flag (shown on the invoice, link and PDF), receipt by email and/or text (Receipt Email / Receipt SMS templates; BCC on email). Tested | done |
| E10a | Refunds | Refund an online payment | Owner: Refund on an online payment (part or all) through Stripe; refunded money is owed again; fee kept (2026-12-14) | have (2026-12-14) |
| E10 | Online pay | Card / ACH, convenience fee, waive fee per invoice, alternative payment instructions | "Pay this invoice" on the invoice link: any amount up to the balance, card / ACH through Stripe Checkout with the fee on top, alternative payment button; recorded once Stripe says paid (ACH after it clears), fee kept on the payment, receipt emailed; per-invoice choices on the office invoice page (2026-12-14) | have (2026-12-14; Stripe test keys needed) |
| E11 | Mark as paid / void / delete / attachments | Yes | Record payment (also from the list), void, delete drafts; attachments (shown to the customer until hidden), company note (office only), "Line item quantity only" on the page and PDF (2026-12-15). Same tests as A1. Compared with DripJobs (screenshots, private) | have |
| E12 | QuickBooks sync | Sync invoice | Degree only | not copying (owner, 2026-12-14: no QuickBooks for Bulldog) |
| E13 | Customer invoice page | Items, payments, pay buttons, language | Items, payments, pay online, "I'll pay another way", attachments, PDF. Not built: language (translation cost, owner's decision) | partial |
| E14 | Statements | Customer statement by email / text / PDF (Current = open invoices, or Date Range = all invoices in a period) | Customer page -> Statements: Current or Date range; Download PDF, Customer view (go.<host>/s/<token>, invoice numbers open each invoice), Email (PDF attached) / Text from the Statement Email / SMS templates. Tested (statements.test, statements.spec); compared with DripJobs | done |
| E15 | Customer credit balance, late-fee exempt, auto-email invoices | Not found in DripJobs: checked the contact page, its tabs and Edit form (2026-12-14); its "Manage Billing" is DripJobs' own subscription billing | None | not in DripJobs (row was a guess) |
| E16 | Invoice PDF | DripJobs layout + PDF options | Designed PDF with PDF options (Settings -> PDF options: columns, logo, footer), late fees / discounts / tax rate / deposit on it, Download PDF; open invoices on one PDF = the statement (E14) | have (2026-12-14) |

## F. Communications

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| F1 | Send proposal / invoice / change order by email | Yes, with templates | Email (PDF attached, button to the link) or text from templates, for proposals, change orders, invoices and the crew work order; sent log with cancel; test mode per company (2026-12-14). Real emails need Bulldog's sending domain **[account: email sender domain]** | have |
| F2 | Send by text | Yes | Yes (Quo, by button) | have |
| F3 | Message templates | ~40 editable email/SMS templates with {keywords}: appointment, booking form, change order, confirmation, financing, invoice, fine print, job scheduled, payment request, proposal, receipt, review request, work order, secret work order… | Settings -> Message templates: every DripJobs customer template has a counterpart, with its keywords and restore default. Added 2026-12-15: Appointment Re-Scheduled (tick on the change form), Job Scheduled / Re-Scheduled (job page, Schedule tab), Change Request Received (automatic, off by default; DripJobs "Confirmation"), Updated Proposal (DripJobs "Resolve"), Financing Offers / Approved (automatic from Acorn's emails, off by default). When DripJobs sends these was not observed: the triggers are our own design. The appointment template covers On-Site Estimate Scheduled; the crew link template covers Work Order. Terms and Conditions are in Settings -> Proposals; Invoice Fineprint (blank in DripJobs) = "How to pay, printed on every invoice" in Settings -> Invoices. Not needed: New User Added (people sign in with Google). `tests/customer-messages.test.ts`, `e2e/customer-messages.spec.ts`; list compared with DripJobs' 39 templates | have (2026-12-15) |
| F4 | Custom send time | "Tomorrow at" time for proposals and invoices | Send later at any Eastern date and time (default tomorrow 8:00); the tick sends it; cancel before it goes (2026-12-14) | have |
| F5 | Drips | Sequences of email/text steps with waits, AI writer, test send, preview; trigger on new lead; pause drips per deal/contact | /drips (Phase 6 part 1): Sales Pipeline / Jobs Pipeline (+ own pipelines) tabs, Pipeline Stages with "N sequences · M drips", sequences per stage (Default, Active, rename, delete, + Add Sequence), drips with name, Active, Wait then send / Send immediately (minutes / hours / days after the card enters the stage), Email / Text / Both, subject + message, DripJobs keywords (click to insert), Preview, Send test; open rate per email drip (tracking image), "No open tracking" for texts. A deal entering a stage (or a job reaching a status) starts the default; leaving stops it. Deal / job page: Drip panel (what's due / sent / skipped, Stop drip, Start / Change drip). Sends through test mode, texts 9 am–8 pm Mon–Sat, "Reply STOP" added, unsubscribe link in every email, logged on the contact's Emails / SMS tabs. Company switch (Drips on; Settings -> Automatic messages). `tests/drips.test.ts`, `e2e/drips.spec.ts`. Jobs Pipeline drips follow DripJobs' job stages since Phase 7 part 1 (existing job drips on "completed" moved to Project Complete). Not built: Generate with AI, your DripJobs drip wording (copy it in with the DripJobs import later) | have |
| F6 | Blast | Mass email/text to contacts | /blasts (Phase 6 part 3, owner; menu Blast): list (status, created by, who, sent, skipped, opened, when) with "No blasts yet" + Start Blast like DripJobs; Start Blast / Edit: name, who gets it (contact type, lead source, salesperson, tag, only contacts with a business; archived contacts left out), Email / Text / Both, subject + message, keywords, Preview. Blast page: who it reaches today per channel and who will be skipped (opted out of blasts / emails / texts, suppressed, no address), Send test, Send now (confirm with the count), Schedule (Eastern time), Cancel (what has not gone is skipped), Duplicate, Delete (drafts / cancelled). The tick sends in batches, re-checks opt-outs, texts wait for 9 am–8 pm Mon–Sat, test mode, unsubscribe link + open tracking in every email, "Reply STOP" on texts, logged on the contact. Same warning as DripJobs when email isn't set up. DripJobs' Start Blast is locked on the account (needs DKIM), so the composer is our design. `tests/blasts.test.ts`, `e2e/blasts.spec.ts` | have |
| F7 | Email inbox | Customer replies route into the CRM; filters by salesperson / PM / unread | None | missing **[account: reply domain]** |
| F8 | Chat / text inbox | Two-way texting per contact | /chat (Phase 6 part 4, Bulldog office; menu Chat with unread count): conversations on the left (initials, name, last text, time, "N new", search, All / Unread), the thread on the right like DripJobs (their texts left, ours right, a line per day, who sent it, automatic drips / blasts / reminders / proposal texts included), message box (Enter sends). Replies go from Bulldog's number (Settings -> Crew paperwork) through test mode. Incoming texts are routed by the number they were sent to: Bulldog's number -> Chat, anything else -> Degree's Texts as before. STOP / START flip the contact's text opt-out (shared customer row, so it stops both companies' texts: the cautious choice). The text is filed on the contact's latest Bulldog deal or job, so "Message received" notifications reach Bulldog's people. Contact page: Chat button. Owner item: Bulldog's Quo number must send its webhooks to /api/webhooks/quo (same Quo workspace, or add its signing secret to QUO_WEBHOOK_SECRET as a comma list). `tests/chat.test.ts`, `e2e/chat.spec.ts` | have |
| F9 | Appointment reminders | Email/SMS reminders before appointments | Phase 6 part 2: Settings -> Automatic messages: Appointment reminders (estimate visits + appointments, N hours before), Job reminders (N days before the start date, from a set hour), Invoice reminders (N days past due, then every N days, up to N); each on/off with email / text ticks, templates in Message templates, 9 am–8 pm Mon–Sat, sent once per time (a moved appointment gets a new one), contact opt-out "reminders", logged on the contact. All start off. DripJobs' own Reminders settings weren't visible (off on the account), so the timing choices are ours. `tests/reminders.test.ts` | have |
| F10 | Review request | Review request email/SMS | Bulldog (Phase 6 part 2): N days after a job is set to Completed, once, with the review link from Settings -> Proposal page ({review-button}); switch + timing in Settings -> Automatic messages | have |
| F11 | Staff notifications | New appointment, proposal accepted/rejected/viewed, invoice viewed/paid, chat received; reply forwarding | Settings -> Notifications: DripJobs' per-event switches per company (owner) plus each person's in app / email / text choice; adds invoice viewed and invoice paid events (2026-12-14). Missing: reply forwarding (phase 6) | have |
| F12 | Opt-outs | Newsletters, drips, all SMS, reminders per contact; customer unsubscribe page | Contact page Opt-outs (drips, blasts, reminders, all emails, all texts, email suppressed); customer page go.<host>/u/<link> from every drip email (tick what you don't want, or everything); changes logged on the contact. Automatic messages honour them; "all emails" covers automatic emails, proposals / invoices still go when the office sends them. Phase 6 part 1 | have |

## G. Contacts, businesses, sales

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| G1 | Contact list | Columns, filters (type, source, salesperson, archived), bulk export/archive, CSV import with template | Columns (customer, business, email, phone, type, source, address, salesperson, balance, created); filters type / source / salesperson / show archived; Bulk actions: export selected (owner), archive selected; import, export. Phase 5 part 1, `e2e/businesses.spec.ts`. Show Business box (only contacts of a business, adds a Business column; Phase 5 part 3). Status filter (Active, Inactive, Invalid Email, Invalid Phone, Opt Out Of Blasts / Drips / Reminders / All Emails / All Texts, Email Suppressed; Phase 6 part 1) | done |
| G2 | Contact record | Several emails/phones/addresses with titles, billing address, type, tags, lead source, deal owner, website, referred by | Main email/phone with labels, more emails/phones with labels (`CustomerChannel`), address labels, billing address (text), contact type, tags, lead source (own column, backfilled from imports), salesperson (deal owner), website, fax, referred by, business link, archive. Phase 5 part 1, `tests/businesses.test.ts`. Opt-out switches (Phase 6 part 1) | done |
| G3 | Contact tabs | Info, deals, proposals/jobs, appointments, invoices, payments, tasks, notes, attachments, emails, texts | Bulldog contact page tabs in DripJobs' order with counts: Information, Deals (cards: stage, address, value, View Deal; New Lead for this contact), Proposals / Jobs, Appointments (New Appointment for this contact), Invoices (status, total, balance), Payments, Tasks (n Open), Notes, Attachments (job files), Emails, SMS (what was sent, with failures). Money cards on top. Phase 5 part 3, `e2e/appointments.spec.ts`. Not built: the Quo tab (calls; Phase 6 with Quo) | done |
| G4 | Businesses | Separate business records (legal name, DBA, industry, primary contact, balance) | /businesses: list (business, DBA, industry, address, primary contact, phone, email, balance, created), search, industry filter, show archived, bulk export/archive, Export; New Business (details, DBA display switch, address, primary contact none/existing/new, billing address); business page: details, balance, contacts (add existing/new, make primary, remove), archive. Phase 5 part 1 | done |
| G5 | Sales pipeline | 8 stages, filters (salesperson, label, source, created/changed dates), saved filter presets, move, advance | Board, labels, pipelines; filter row on the board (preset, salesperson, label, stage, source, created / changed date ranges, search), saved filter presets per person (`SavedView`), deal salesperson (`Deal.ownerId`). Phase 5 part 2, `tests/sales-list.test.ts`, `e2e/sales-list.spec.ts`. Our Default preset is Anytime (DripJobs' Default starts at Last 90 days) | done |
| G6 | Sales list | Table with manageable columns, saved views, export CSV, archive, re-open | /sales/list: Total deals / value, the 13 DripJobs columns, Manage columns (show/hide, reorder, built-in views Default / Sales / Minimal, Save as view), sort by column, Show 10–100/All entries, pages, Export CSV (columns on screen), Bulk actions export / archive selected, Show archived + Re-open. Archived deals leave the board. Phase 5 part 2. Not built: frozen (pinned) columns | done |
| G7 | New lead / appointment / request | New lead, new appointment (7 event types), send booking request link | New Lead (board, list, contact); New Appointment ▾ with the 7 event types (Appointments page and the contact's Appointments tab). An On-Site Estimate creates the deal in Estimate Scheduled, as DripJobs does. Phase 5 part 3, `tests/appointments.test.ts`. Phase 8: Send booking link (Appointments page and the contact's Appointments tab): pick the form, email / text / both, wording from Settings -> Message templates, test mode respected. `e2e/booking-forms.spec.ts` | have |
| G8 | Appointments calendar | Month / 3 days, event types colour-coded, Google events, holidays, per user | /appointments: Month / 3 Days, ‹ month ›, Today, All Event Types, All Users, Holidays switch; chips "time – Name - Type" in the event colour; your own Google Calendar events (marked Google); estimate visits open the deal, other types open the appointment page. Phase 5 part 3 | done |
| G9 | Appointment form | Business or person, new/existing, event colour, assign, address, details, send email/SMS confirmation, start drip | Customer Type (Individual / Business, a new contact joins the business), existing or new contact, for estimates lead source / deal name / project manager, the 22 event colours (each type has its usual colour; On-Site Estimate purple and Site Visit mint as in DripJobs, the other five are ours), Assign To, date / start / end (end follows start), address (blank = the contact's), details, Send Email / Send SMS (SMS text editable; templates "Appointment Confirmation" in Settings -> Templates; test mode reaches test addresses only; logged on the appointment), double-booking warning with Save anyway. Edit / delete; Google Calendar copy for the person assigned. Reminders follow Settings -> Automatic messages (Phase 6). Start drip on estimates: the usual one, no drip, or a chosen sequence; `tests/small-gaps.test.ts`, `e2e/small-gaps.spec.ts` | have (2026-12-15) |
| G10 | AI deal assistant | Paid add-on ($39/mo) | None | skip unless asked |

## H. Jobs

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| H1 | Jobs pipeline | Project accepted, scheduled, materials pending, in progress, complete; send work order / send invoice / note / reassign from card | Phase 7 part 1: DripJobs' five columns (+ On Hold / Estimating when used; lib/job-stages.ts, `Job.jobStage`; no start date = Project Accepted, a first start date moves it to Project Scheduled), filters Salesperson / Project Manager / Crews / Labels / Lead Source / Changed Date + Go / Reset, cards with balance of total, invoice link, dates, crew colour or "No crew assigned", Work order link, project manager, contact, "Updated ago", Move to; Total revenue per column. Moves start/stop job drips. `tests/job-stages.test.ts`, `e2e/job-stages.spec.ts`. Compared with DripJobs (screenshots, private). Filter presets shared with the Jobs List (part 2). Card menu (2026-12-15): email / text work order, email / text invoice, add note, reassign, labels; `e2e/small-gaps.spec.ts` | have |
| H2 | Jobs list | ~25 columns (PM, crew, proposal/invoice ids and status, dates), saved views, CSV | Phase 7 part 2: /jobs with all of DripJobs' columns in its order (+ optional lead source, last change, purchase orders, not here yet), sort by any column, Manage columns (show / hide / reorder, saved views), filter row + presets (shared with the Jobs Pipeline), Search, Show archived, entries per page, totals, Export CSV, bulk export / archive, Re-open. Stage date, work started and completed days are stamped by the stage moves; Edit work dates on the job page. `tests/jobs-list.test.ts`, `e2e/jobs-list.spec.ts`. Compared with DripJobs (screenshots, private). Labels can be changed from the row (2026-12-15) | have |
| H3 | Project manager | Per job, reassign salesperson + PM | Job page Team section: salesperson (from the deal / contact), project manager (owner or Bulldog office) and crew, Edit dialog; logged on the job; board filter. Salesperson is changed on the deal or contact | have |
| H4 | Job schedule | Month / 3 days, per user, holidays | Same | have |
| H5 | Work orders list | Status, amount, paid, balance | Work orders | have |
| H6 | Recurring jobs | One time / recurring, frequency, first service | Phase 7 part 3: job page Repeat section: Type (One Time / Recurring), Service frequency (DripJobs' nine), First service, optional last day, price of each job, days ahead to make it; each service becomes its own job with the same customer, address, crew, labels and checklist. `tests/recurring-jobs.test.ts`, `e2e/recurring-jobs.spec.ts`. DripJobs has these fields but hides them on Bulldog's account, so what it does after saving could not be observed: making the jobs is our own design | have |
| H7 | Crews | Name + colour | Settings -> Crews (Bulldog, owner): Add New Crew, name + one of the 22 colours, Edit, Delete (its jobs go back to "No crew assigned"); one crew per job. Crew members (people, pay) stay under Crew | have |
| H8 | Employees / subcontractors (cost settings) | Lists for job costing | Phase 7 part 3: Crew has a third type, Employee (name, email, phone, address, wage before burden; no contractor paperwork or crew payments); Settings -> Job costing has the burden percent, added to employees' logged hours from then on. Subcontractors already had company, insurance policies + expiry, workers' comp, W-9, price. `tests/work.test.ts`, `e2e/crew.spec.ts`. Form compared with DripJobs (screenshots, private) | have |
| H9 | Job costing | Paid add-on, not enabled for Bulldog | Built (ours) | have |
| H10 | Production rates | Paid add-on, not enabled for Bulldog | None | skip unless asked |
| H11 | Photos | CompanyCam integration | Our own photo app | have |

## I. Booking form & portal

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| I1 | Booking forms | Several forms, submissions count, link, duplicate, edit, send to developer (embed) | Phase 8: Settings -> Booking forms: list with submissions and link, Add / Edit / Duplicate / Delete (not the default); per form: name, link name, header title + description, hide details / dates, photos (required, label), socials + website, company info, lead source, thank-you page, drip sequence, days, custom questions (short answer / checkboxes / dropdown), QR code + download, embed code, Book Now button, Send to Developer. `tests/booking-forms.test.ts`, `e2e/booking-forms.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| I2 | Appointment request page | Contact, address, service details, preferred + alternate date, time of day, start timeframe, photos, terms consent | Phase 8: go.<host>/book/<slug>, DripJobs' five numbered sections, text consent (none = a new contact starts opted out of texts), Terms + Privacy pages for Bulldog (wording to be reviewed by the owner). Makes the contact and a deal in Estimate Requested with an Appointment request card and the photos; starts the form's drip. `tests/booking-forms.test.ts`, `e2e/booking-forms.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| I3 | Customer portal | Proposals, invoices, request appointment, email settings | Phase 8, rebuilt 2026-12-18 to DripJobs' layout: My Proposals / Invoices card lists with status pills (Pending, Scheduled, Partially paid…), proposal page (header card, packages, add-ons, Your Investment, signature, change-order cards above), invoice page (Payment Requested banner with Pay with Card / Bank / Other), Email Settings, Request Appointment (B16) | have |

## J. Reports

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| J1 | Metrics | Date range, insights, table / chart | Phase 9: /metrics (menu "Metrics", owner): periods + own dates; sales, jobs won, average job size, closing ratio, set rate, appointments; plain-English insights worked out from the records (not AI); ten cards (leads by source, leads to appointments, sales and closing ratio by source / salesperson / ZIP, sales by crew / product), table or chart, each row opens its report; print or save as PDF (whole page; DripJobs has a PDF per card). Production-rate cards not copied. `tests/metrics.test.ts`, `e2e/metrics.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| J2 | Reports | Leads, leads by source, proposals sent, leads → appointments, sales by source / salesperson / zip / crew / product, closing ratio by salesperson / source / zip, closed deals; filters; CSV | Phase 9: /metrics/reports: Leads, Closed Deals, Sales, Production, Total Proposals Sent, with DripJobs' filters, dates, count + total, CSV. Money, owed, job profit stay in /reports | have |
| J3 | Activity | Emails, invoices, proposals, SMS feed | Activity feed | have |

## K. Settings & admin

| # | Feature | DripJobs | We have | Status |
|---|---|---|---|---|
| K1 | Company info | Name, short name, business type, time zone, license #, phone, tax rate, tax registration # on invoices, addresses, billing address | Phase 9: Settings -> Company: all of these; license number prints on proposal / change order / invoice PDFs, tax registration number on invoices (switch), billing address as "Remit to". Time zone is fixed to Eastern. `tests/catalog-company.test.ts`, `e2e/products-company.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| K2 | Brand | Logo icon + full logo, website, review URL, social profiles, accent colour, hero image | Logo (Invoices), website / review link / socials / hero (Proposal page), accent colour (Company; refused when white text on it is hard to read). One logo, not a separate icon. `tests/app-settings.test.ts`, `e2e/app-settings.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| K3 | Email settings | Reply email, BCC on receipt, custom email domain (verify) | Settings -> Email and texting: sender, reply email, BCC on receipt, test mode (2026-12-14). Verifying Bulldog's domain needs the email account | partial **[account]** |
| K4 | Calendar settings | Event types, holiday region, banner shows crew / job total | Phase 9: Settings -> Calendars: own event types (add, rename, colour, delete; On-Site Estimate only changes colour), Google Event colour, holidays on by default, crew names / job total on the job schedule. Holidays are US only. `tests/app-settings.test.ts`, `e2e/app-settings.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| K5 | App settings | Contact tags, payment methods, lead sources, internal lead sources, default job start time, send times, default salesperson / PM / signatory, drips defaults, estimate settings | Phase 9: Settings -> App defaults: all of these; office-only lead sources in Lead sources; pausing drips + reminders in Automatic messages; countersign on Proposal page. Built-in ways to pay can be hidden, not invented. "On-Site Estimate Communication" is inferred: ours starts the confirmation boxes ticked. `tests/app-settings.test.ts`, `e2e/app-settings.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| K6 | Products / services | Type, category, SKU, status, taxable, units of measure, bulk set type/category/tax/status, duplicate, export | Phase 9: /quotes/products: filters (type, category, taxable, status, search), sortable columns, category (rename / join), SKU (one item each), manufacturer, unit suggestions, bulk change, duplicate, export all or ticked. Not copied: coverage rates, EPA / chemical fields, QuickBooks accounts; product photo and attachments not built. Same tests as K1 | have |
| K7 | Users | Roles, status (active / pending / invite expired), invite | Phase 9: Team: phone, what they do (salesperson, project manager, job costing), status, search + filters. Access is still owner / office / tech; "Job costing" opens that page to office staff, the other two are labels. No invite email: people sign in with Google once added. `tests/app-settings.test.ts`, `e2e/app-settings.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| K8 | My profile | Google Calendar sync (appointments, jobs), notifications by email/text, 2-step sign-in, email signature | Phase 9: Settings -> My profile: details, email signature, calendar view, Google copies on/off for appointments and job days; alerts under Notifications; 2-step sign-in is the Google account's. One address, not a separate billing one. `tests/app-settings.test.ts`, `e2e/app-settings.spec.ts`. Compared with DripJobs (screenshots, private) | have |
| K9 | Card labels | Name, pipeline, colour | Same | have |
| K10 | Integrations | QuickBooks, CompanyCam, Routemize, Angi leads webhook, Zapier, Quo | Quo, Google, MCP (Claude) | partial **[decision: which]** |
| K11 | Payments settings | Stripe connect, card/ACH fees, alternative payments + instructions, defaults for proposals and invoices, currency | Settings -> Payments: Stripe status (test / live / not connected), card fee %, ACH fee % + cap, alternative payment button name + proposal / financing instructions, deposit and invoice defaults, USD (2026-12-14). Keys go in the app settings, not a Stripe login button | partial **[account: Stripe keys]** |

## L. Not copying (unless you ask)
DJ Academy (training), DripJobs billing, Brand Finder (pulls brand from website), AI deal assistant (paid), Production
Rates (paid, not enabled), Google-Translate language picker (needs a paid translation service).

---

## Phases (proposed order: what you use most first)

1. **Proposals and change orders, 1:1** (A, B, C, D). Part 1 released 2026-12-14 (PDFs, customer page, PDF options,
   proposal page settings, documents, countersign, video); compared side by side with DripJobs (screenshots kept in a
   private folder outside the repo because the DripJobs ones show real customers). Part 2 released 2026-12-14 (Add Multiple, item type + measurements, per-line tax column, $ deposit and $ payments, project address per proposal, secret crew work order link); still open from phase 1: attachments per line, tax rate per item, sending the work order. Proposal and change order PDFs, the full customer page (hero, trust
   builders, about us, social proof, section order, documents, video, countersign), builder gaps (per-line tax column,
   item types and measurements, Add Multiple, save as product, duplicate line, $ deposit, $ schedule payments,
   address per proposal, secret work order), PDF options screen.
2. **Sending by email + templates** (F1, F3, F4, D4, E7, F11). Part 1 released 2026-12-14 (test mode per company, email/text sending from templates with send-later, message templates, notifications with switches); part 2 released 2026-12-14 (receipts with BCC, payment requests with Mark as paid, change order accepted email/SMS; 13 templates). Proposal / change order / invoice / receipt / payment
   request emails from Bulldog's own address, editable templates with keywords, send time, staff notifications.
   Settings -> Notifications: an on/off switch for each kind of staff notification (new appointment, proposal
   viewed / accepted / rejected, change order, invoice viewed / paid, message received), per person, by email / text /
   in app. **[account: Bulldog email sender — DNS records on Bulldog's domain]**
3. **Online payments + Acorn** (A14, A15, B9, B14, E10, K11). Part 1 released 2026-12-14 (Stripe Checkout in test mode: settings, invoice Pay, Approve & Pay); part 2 released 2026-12-14 (Acorn widget + Financing list, refunds). Stripe in test mode: Approve & Pay deposit, pay invoice
   by card / ACH, convenience fees, receipts, refunds. Acorn financing on proposals ("From $X/month", Check my rate)
   and a Financing list. **[account: Stripe live keys later; Acorn partner link]**
4. **Invoices complete** (E). Part 1 released 2026-12-14 (late fee, discount, tax rate + taxable lines, add from products, editable number / salesperson / address, Download PDF / Customer view). Part 2 released 2026-12-14 (list amount filter, totals, export, Receive payment from the list, new job + invoice in one step, payment note + deposit flag, text receipts). Part 3 released 2026-12-14 (customer statements). Still open in E: invoice attachments (E11), Offline requested status (E1). Late fee, invoice discount, custom number, payment requests, statements, credit
   balance, invoice PDF options, open invoices on PDF.
5. **Contacts, businesses, sales list** (G). Businesses, multi email/phone/address, contact tabs, opt-outs, sales list
   table with saved views, pipeline filters + saved presets, appointment form with event types and confirmations.
6. **Follow-up: drips, inbox, texts, reviews** (F5–F10, F12). Part 1 (2026-12-14): drips (sales + jobs pipelines), contact opt-outs + Status filter, unsubscribe page, Settings -> Automatic messages switch. Part 2 (2026-12-14): appointment / job / invoice reminders and review requests, each with a switch and timing. Part 3 (2026-12-14): Blasts. Part 4 (2026-12-14): Chat (two-way texting). Drip sequences with your 8-step new-lead drip,
   two-way texting for Bulldog, email inbox with reply routing, appointment reminders, review requests, blasts,
   unsubscribe page. Every reminder and automatic message gets its own on/off switch in Settings (appointment
   reminders, invoice reminders, proposal follow-ups, review requests, drips). **[account: reply-routing domain; Bulldog Quo number now, Twilio later]**
7. **Jobs** (H). Job pipeline stages (materials pending…), project manager, reassign, jobs list columns + views,
   send work order / secret work order, recurring jobs, crew colours.
8. **Booking form and portal** (I). Bulldog booking forms, appointment request page with photos, portal menu.
9. **Reports and settings** (J, K). DripJobs-style report set (closing ratios etc.), company info fields, user
   invites/status, product categories/SKU/UOM/bulk edit, calendar settings, profile notifications.
10. **Optional, your call**: translation **[decision: cost]**, Routemize / Angi leads **[decision]**.
    Not building: QuickBooks for Bulldog (owner, 2026-12-14).

## Decisions / accounts needed from you
- **Stripe**: an account for Bulldog (I start with test keys; live keys only when you say).
- **Email sender**: send from an address on Bulldog's domain; needs DNS records added at the domain host (Resend).
- **Texting**: Bulldog's Quo number in Settings, and its A2P registration (DripJobs shows Twilio A2P not registered).
- **Acorn**: yes (owner, 2026-12-14). Needs Bulldog's Acorn partner link/ID when we reach phase 3.
- **Translation**: worth paying for a translation service? (Default: skip.)
- **QuickBooks**: no for Bulldog (owner, 2026-12-14).
- **Reminders and notifications**: each one gets an on/off switch in Settings (owner, 2026-12-14). Built in
  phases 2 and 6; invoice reminders start off.

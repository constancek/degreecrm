// Customer message templates (DripJobs "System Communication Templates"): only the ones something in the app sends.
// Pure module: shared by Settings, the send dialogs and the sender. Keywords use DripJobs' names; a keyword with no
// value is left as written, as DripJobs does.

export type TemplateKey = keyof typeof TEMPLATES;
export type Channel = "email" | "sms";

const COMMON = ["company-name", "company-phone", "company-website", "customer-name", "first-name", "last-name", "current-user-name", "current-user-email", "job-name", "job-number"];

export const TEMPLATES = {
  proposal_email: {
    label: "Proposal Email",
    channel: "email",
    subject: "Your proposal from {company-name}",
    body: "Hi {customer-name},\n\nPlease see the attached quote and click the button below to accept. Feel free to let us know if you have any questions!\n\n{view-quote-button}\n\nThanks, {current-user-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "proposal-number", "proposal-total", "view-quote-button"],
  },
  proposal_sms: {
    label: "Proposal SMS",
    channel: "sms",
    subject: "",
    body: "Please see the attached quote from {company-name} {view-quote-button}",
    keywords: [...COMMON, "proposal-number", "proposal-total", "view-quote-button"],
  },
  change_order_email: {
    label: "Change Order Email",
    channel: "email",
    subject: "Change order {change-order-number} from {company-name}",
    body: "Hi, {first-name}!\n\nPlease click the button below to review, sign, and accept the following Change Order {change-order-number} in the amount of {change-order-total}. If you have any questions or if you would like us to make an adjustment to the scope, please email back or call: {company-phone}\n\n{view-change-order-button}\n\nThank you!\n\n{current-user-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "change-order-number", "change-order-total", "view-change-order-button"],
  },
  change_order_sms: {
    label: "Change Order SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! Your Change Order {change-order-number} from {company-name} is ready for review. Please click this link to sign and accept: {view-change-order-button}",
    keywords: [...COMMON, "change-order-number", "change-order-total", "view-change-order-button"],
  },
  invoice_email: {
    label: "Invoice Email",
    channel: "email",
    subject: "Invoice {invoice-number} from {company-name}",
    body: "Hi {customer-name},\n\nThank you for your business. Please see the attached invoice for {invoice-balance} and let us know if you have any questions!\n\n{online-payment-button}\n\nThanks, {current-user-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "invoice-number", "invoice-balance", "invoice-due-date", "online-payment-button"],
  },
  invoice_sms: {
    label: "Invoice SMS",
    channel: "sms",
    subject: "",
    body: "Please review invoice {invoice-number} from {company-name}: {online-payment-button}",
    keywords: [...COMMON, "invoice-number", "invoice-balance", "invoice-due-date", "online-payment-button"],
  },
  change_order_accepted_email: {
    label: "Change Order Accepted Email",
    channel: "email",
    subject: "Change order {change-order-number} accepted",
    body: "Hi, {first-name}!\n\nThis is a confirmation that a Change Order in the amount of {change-order-amount} has been accepted on your behalf for {job-name}.\n\nThe invoice ({invoice-number}) and work order have been updated automatically to reflect this change.\n\nIf you have any questions, please call us at {company-phone} or visit {company-website}.\n\nThank you!\n\n{current-user-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "change-order-number", "change-order-amount", "invoice-number", "view-change-order-button"],
  },
  change_order_accepted_sms: {
    label: "Change Order Accepted SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! A Change Order ({change-order-amount}) for {job-name} has been accepted on your behalf. Your invoice and work order have been updated. Questions? Call {company-phone}. - {company-name}",
    keywords: [...COMMON, "change-order-number", "change-order-amount", "invoice-number", "view-change-order-button"],
  },
  payment_request_email: {
    label: "Payment Request Email",
    channel: "email",
    subject: "Payment request from {company-name}",
    body: "Hi, {first-name}!\n\nThis is a request for a progress payment on our project.\n\nPlease make a progress payment in the amount of: {payment-request-amount} by clicking the button below.\n\n{online-payment-button}\n\nIf you have any questions regarding this progress payment request, please call our office: {company-phone}.\n\nThank you!\n\n{salesperson-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "salesperson-name", "invoice-number", "invoice-balance", "payment-request-amount", "online-payment-button"],
  },
  payment_request_sms: {
    label: "Payment Request SMS",
    channel: "sms",
    subject: "",
    body: "Hi there! This is a request for a progress payment on your project with {company-name}. Please make a progress payment in the amount of: {payment-request-amount}. You can view your invoice here: {online-payment-button}",
    keywords: [...COMMON, "salesperson-name", "invoice-number", "invoice-balance", "payment-request-amount", "online-payment-button"],
  },
  receipt_email: {
    label: "Receipt Email",
    channel: "email",
    subject: "Receipt for your payment to {company-name}",
    body: "Hi {customer-name},\n\nThank you for your payment of {payment-amount} towards invoice #{invoice-number}. Please allow up to 48 hours for this to reflect on your credit card / bank statement!\n\nThanks,\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "invoice-number", "invoice-balance", "payment-amount", "payment-date", "online-payment-button"],
  },
  receipt_sms: {
    label: "Receipt SMS",
    channel: "sms",
    subject: "",
    body: "Hi {first-name}, thank you for your payment of {payment-amount} towards invoice #{invoice-number} with {company-name}. Balance remaining: {invoice-balance}.",
    keywords: [...COMMON, "invoice-number", "invoice-balance", "payment-amount", "payment-date", "online-payment-button"],
  },
  statement_email: {
    label: "Statement Email",
    channel: "email",
    subject: "{company-name} Statement",
    body: "Hi {customer-name},\n\nPlease see your statement from {company-name}. Balance due: {statement-balance}.\n\n{view-statement-button}\n\nIf you have any questions, please call our office: {company-phone}.\n\nThank you!\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "statement-balance", "statement-period", "view-statement-button"],
  },
  statement_sms: {
    label: "Statement SMS",
    channel: "sms",
    subject: "",
    body: "Hi {first-name}, here is your statement from {company-name}. Balance due: {statement-balance}. {view-statement-button}",
    keywords: [...COMMON, "statement-balance", "statement-period", "view-statement-button"],
  },
  secret_work_order_email: {
    label: "Secret Work Order Email",
    channel: "email",
    subject: "Work order {job-number}",
    body: "Hi, please view the work order for {job-name}\n\n{view-secret-work-order-button}",
    keywords: [...COMMON, "view-secret-work-order-button"],
  },
  secret_work_order_sms: {
    label: "Secret Work Order SMS",
    channel: "sms",
    subject: "",
    body: "Hi, please view the work order for {job-name}: {view-secret-work-order-button}",
    keywords: [...COMMON, "view-secret-work-order-button"],
  },
  booking_link_email: {
    label: "Booking Link Email",
    channel: "email",
    subject: "Request your appointment with {company-name}",
    body: "Thank you for requesting an appointment with {company-name}.\n\nPlease click the button below to fill out your information:\n\n{booking-form-link}\n\nThank you,\n{company-name}\n{company-phone}",
    keywords: ["company-name", "company-phone", "company-website", "current-user-name", "current-user-email", "booking-form-link"],
  },
  booking_link_sms: {
    label: "Booking Link SMS",
    channel: "sms",
    subject: "",
    body: "Thank you for requesting an appointment! Please schedule your appointment with {company-name} here: {booking-form-link}",
    keywords: ["company-name", "company-phone", "company-website", "current-user-name", "current-user-email", "booking-form-link"],
  },
  appointment_email: {
    label: "Appointment Confirmation Email",
    channel: "email",
    subject: "Your {appointment-type} with {company-name}",
    body: "Hi, {first-name}!\n\nThis confirms your {appointment-type} on {appointment-date} at {appointment-time}, at {appointment-location}, with {salesperson-name}.\n\nIf you have any questions or need to change the time, just reply to this email or call {company-phone}.\n\nThank you!\n{company-name}",
    keywords: [...COMMON, "appointment-type", "appointment-date", "appointment-time", "appointment-location", "salesperson-name"],
  },
  appointment_sms: {
    label: "Appointment Confirmation SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! Your {appointment-type} with {company-name} is set for {appointment-date} at {appointment-time}, at {appointment-location}, with {salesperson-name}. Reply here if you have questions or need to change it.",
    keywords: [...COMMON, "appointment-type", "appointment-date", "appointment-time", "appointment-location", "salesperson-name"],
  },
  appointment_reminder_email: {
    label: "Appointment Reminder Email",
    channel: "email",
    subject: "Reminder: your {appointment-type} on {appointment-date}",
    body: "Hi, {first-name}!\n\nA reminder of your {appointment-type} with {company-name} on {appointment-date} at {appointment-time}, at {appointment-location}, with {salesperson-name}.\n\nIf you need to change the time, just reply to this email or call {company-phone}.\n\nThank you!\n{company-name}",
    keywords: [...COMMON, "appointment-type", "appointment-date", "appointment-time", "appointment-location", "salesperson-name"],
  },
  appointment_reminder_sms: {
    label: "Appointment Reminder SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! A reminder of your {appointment-type} with {company-name} on {appointment-date} at {appointment-time}, at {appointment-location}. Reply here if you need to change it.",
    keywords: [...COMMON, "appointment-type", "appointment-date", "appointment-time", "appointment-location", "salesperson-name"],
  },
  job_reminder_email: {
    label: "Job Reminder Email",
    channel: "email",
    subject: "Your project starts {job-start-date}",
    body: "Hi, {first-name}!\n\nA reminder that work on {job-name} starts {job-start-date} at {job-location}.\n\nIf you have any questions before then, reply to this email or call {company-phone}.\n\nThank you!\n{company-name}",
    keywords: [...COMMON, "job-start-date", "job-location"],
  },
  job_reminder_sms: {
    label: "Job Reminder SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! A reminder from {company-name}: work on {job-name} starts {job-start-date}. Reply here with any questions.",
    keywords: [...COMMON, "job-start-date", "job-location"],
  },
  invoice_reminder_email: {
    label: "Invoice Reminder Email",
    channel: "email",
    subject: "Reminder: invoice {invoice-number} from {company-name}",
    body: "Hi {customer-name},\n\nA friendly reminder that invoice {invoice-number} has a balance of {invoice-balance}, due {invoice-due-date}.\n\n{online-payment-button}\n\nIf you've already paid, thank you, and please ignore this reminder.\n\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "invoice-number", "invoice-balance", "invoice-due-date", "online-payment-button"],
  },
  invoice_reminder_sms: {
    label: "Invoice Reminder SMS",
    channel: "sms",
    subject: "",
    body: "Hi {first-name}, a reminder from {company-name}: invoice {invoice-number} has a balance of {invoice-balance}. {online-payment-button}",
    keywords: [...COMMON, "invoice-number", "invoice-balance", "invoice-due-date", "online-payment-button"],
  },
  review_request_email: {
    label: "Review Request Email",
    channel: "email",
    subject: "How did we do, {first-name}?",
    body: "Hi, {first-name}!\n\nThank you for choosing {company-name} for {job-name}. If you were happy with the work, a short review would mean a lot to us.\n\n{review-button}\n\nThank you!\n{company-name}",
    keywords: [...COMMON, "review-button"],
  },
  review_request_sms: {
    label: "Review Request SMS",
    channel: "sms",
    subject: "",
    body: "Hi {first-name}, thank you for choosing {company-name}! If you were happy with the work, would you leave us a quick review? {review-button}",
    keywords: [...COMMON, "review-button"],
  },
  appointment_rescheduled_email: {
    label: "Appointment Re-Scheduled Email",
    channel: "email",
    subject: "Your {appointment-type} has a new time",
    body: "Hi, {first-name}!\n\nWe've re-scheduled your {appointment-type} for {appointment-time} on {appointment-date} at {appointment-location}.\n\nPlease let us know if you have any questions!\n\nThank you!\n{company-name}",
    keywords: [...COMMON, "appointment-type", "appointment-date", "appointment-time", "appointment-location", "salesperson-name"],
  },
  appointment_rescheduled_sms: {
    label: "Appointment Re-Scheduled SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! We've re-scheduled your {appointment-type} for {appointment-time} on {appointment-date} at {appointment-location}. Please let us know if you have any questions! Thank you! - {company-name}",
    keywords: [...COMMON, "appointment-type", "appointment-date", "appointment-time", "appointment-location", "salesperson-name"],
  },
  job_scheduled_email: {
    label: "Job Scheduled Email",
    channel: "email",
    subject: "Your project with {company-name} is scheduled",
    body: "Hi, {first-name}!\n\nGreat news! Your project with {company-name} has been tentatively scheduled for {job-date}. If anything changes, we will let you know promptly. Please feel free to call our office if you have any questions.\n\nThank you!\n\n{current-user-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "job-date", "job-location"],
  },
  job_scheduled_sms: {
    label: "Job Scheduled SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! We've tentatively scheduled your project to start on {job-date}. Please let us know if you have any questions. Thank you! - {company-name}",
    keywords: [...COMMON, "job-date", "job-location"],
  },
  job_rescheduled_email: {
    label: "Job Re-Scheduled Email",
    channel: "email",
    subject: "Your project with {company-name} has a new date",
    body: "Hi, {first-name}!\n\nYour project with {company-name} has been re-scheduled for {job-date}.\n\nPlease let us know if you have any questions or concerns.\n\nThank you!\n\n{current-user-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "job-date", "job-location"],
  },
  job_rescheduled_sms: {
    label: "Job Re-Scheduled SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! Your project with {company-name} has been re-scheduled for {job-date}. Please let us know if you have any questions, thank you! {current-user-name}",
    keywords: [...COMMON, "job-date", "job-location"],
  },
  change_request_email: {
    label: "Change Request Received Email",
    channel: "email",
    subject: "We got your comments on proposal {proposal-number}",
    body: "Hi, {first-name}!\n\nThank you for your feedback on the proposal.\n\nWe've received your comment: \"{feedback}\" and we're reviewing it. Once we are finished, you will hear from us.\n\nYou can always add more comments on the proposal page:\n\n{view-quote-button}\n\nThank you!\n\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "proposal-number", "feedback", "view-quote-button"],
  },
  change_request_sms: {
    label: "Change Request Received SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! We received the feedback you submitted on the proposal. We're reviewing it and will get back to you shortly. Thank you! - {company-name}",
    keywords: [...COMMON, "proposal-number", "feedback", "view-quote-button"],
  },
  proposal_updated_email: {
    label: "Updated Proposal Email",
    channel: "email",
    subject: "Your updated proposal from {company-name}",
    body: "Hi, {first-name}!\n\nWe have updated the proposal with the requested changes!\n\nTo view, sign and accept the proposal, please click the button below.\n\n{view-quote-button}\n\nThank you!\n\n{current-user-name}\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "proposal-number", "proposal-total", "view-quote-button"],
  },
  proposal_updated_sms: {
    label: "Updated Proposal SMS",
    channel: "sms",
    subject: "",
    body: "Hi, {first-name}! We've updated your proposal with the requested changes. To view, click here: {view-quote-button}. Thank you!",
    keywords: [...COMMON, "proposal-number", "proposal-total", "view-quote-button"],
  },
  financing_offers_email: {
    label: "Financing Offers Received Email",
    channel: "email",
    subject: "You have financing offers to look at",
    body: "Hi {first-name},\n\nExciting news: lenders have reviewed your application through Acorn Finance and you have prequalified offers to consider.\n\nWhat happens next:\n\n1. Check your email from Acorn Finance to view your offers.\n2. Compare the options and choose the one that fits you best.\n3. Finish directly with the lender.\n\nIf you have any questions along the way, feel free to reach out.\n\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "proposal-number", "view-quote-button"],
  },
  financing_approved_pending_email: {
    label: "Financing Approved (Proposal Pending) Email",
    channel: "email",
    subject: "Your financing is approved",
    body: "Hi {first-name},\n\nGreat news: your financing for your project with {company-name} has been approved.\n\nTo accept your proposal, please click the button below:\n\n{view-quote-button}\n\nWe're excited to get started and will be in touch with next steps!\n\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "proposal-number", "view-quote-button"],
  },
  financing_approved_accepted_email: {
    label: "Financing Approved (Proposal Accepted) Email",
    channel: "email",
    subject: "Your financing is approved",
    body: "Hi {first-name},\n\nGreat news: your financing for your project with {company-name} has been approved.\n\nIf there's a deposit for your project, we'll send you a link to pay it or arrange a time to collect it in person.\n\nWe're excited to get started and will be in touch with next steps!\n\n{company-name}\n{company-phone}",
    keywords: [...COMMON, "proposal-number", "view-quote-button"],
  },
} as const satisfies Record<string, { label: string; channel: Channel; subject: string; body: string; keywords: string[] }>;

export const TEMPLATE_KEYS = Object.keys(TEMPLATES) as TemplateKey[];

/** Which template a record kind uses for a channel. A kind without a channel can't be sent that way. */
export const TEMPLATE_FOR: Record<string, Partial<Record<Channel, TemplateKey>>> = {
  quote: { email: "proposal_email", sms: "proposal_sms" },
  change_order: { email: "change_order_email", sms: "change_order_sms" },
  change_order_accepted: { email: "change_order_accepted_email", sms: "change_order_accepted_sms" },
  invoice: { email: "invoice_email", sms: "invoice_sms" },
  payment_request: { email: "payment_request_email", sms: "payment_request_sms" },
  receipt: { email: "receipt_email", sms: "receipt_sms" },
  statement: { email: "statement_email", sms: "statement_sms" },
  work_order: { email: "secret_work_order_email", sms: "secret_work_order_sms" },
  booking_link: { email: "booking_link_email", sms: "booking_link_sms" },
  quote_updated: { email: "proposal_updated_email", sms: "proposal_updated_sms" },
  job_scheduled: { email: "job_scheduled_email", sms: "job_scheduled_sms" },
  job_rescheduled: { email: "job_rescheduled_email", sms: "job_rescheduled_sms" },
} satisfies Record<MessageKind, Partial<Record<Channel, TemplateKey>>>;
export const MESSAGE_KINDS = ["quote", "change_order", "change_order_accepted", "invoice", "payment_request", "receipt", "statement", "work_order", "booking_link", "quote_updated", "job_scheduled", "job_rescheduled"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** Keywords that stand for a link; in an email they become a button, in a text the bare link. */
export const BUTTONS: Record<string, string> = {
  "view-quote-button": "View proposal",
  "view-change-order-button": "View change order",
  "online-payment-button": "View invoice",
  "view-secret-work-order-button": "View work order",
  "view-statement-button": "View statement",
  "review-button": "Leave a review",
  "booking-form-link": "Request an appointment",
};

/** Replaces {keyword}s that have a value; anything else stays as written. */
export function fillTemplate(text: string, values: Record<string, string | undefined>): string {
  return text.replace(/\{([a-z0-9-]+)\}/g, (all, k: string) => {
    const v = values[k];
    return v === undefined ? all : v;
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * An email body (already filled, but with button keywords still in place) as HTML. `link` is the record's private link;
 * a button keyword on a line of its own becomes a button, elsewhere a plain link.
 */
export function emailHtml(body: string, link: string, color = "#b91c1c"): string {
  const keys = Object.keys(BUTTONS);
  const lines = body.split("\n").map((line) => {
    const alone = keys.find((k) => line.trim() === `{${k}}`);
    if (alone) return `<p style="margin:20px 0"><a href="${esc(link)}" style="background:${color};color:#fff;padding:12px 20px;text-decoration:none;display:inline-block;font-weight:600">${esc(BUTTONS[alone]!)}</a></p>`;
    let html = esc(line);
    for (const k of keys) html = html.split(`{${k}}`).join(`<a href="${esc(link)}">${esc(BUTTONS[k]!)}</a>`);
    return html ? `<p style="margin:0 0 10px">${html}</p>` : "";
  });
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:600px">${lines.join("\n")}</div>`;
}

/** The same body as plain text: button keywords become the link. */
export function emailText(body: string, link: string): string {
  return fillTemplate(body, Object.fromEntries(Object.keys(BUTTONS).map((k) => [k, link])));
}

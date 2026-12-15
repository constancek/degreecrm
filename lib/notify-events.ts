// Staff notification events (DripJobs Settings -> Notifications), each with the Activity types that trigger it.
// Pure module: Settings shows it, services/notify.ts sends by it.

export const NOTIFY_EVENTS = {
  new_appointment: { label: "New appointment", help: "When an appointment is booked or set.", types: ["deal_appointment", "appointment_set", "booking_request"] },
  proposal_accepted: { label: "Proposal accepted", help: "When a customer accepts a proposal or signs an estimate.", types: ["quote_accepted", "proposal_signed"] },
  proposal_rejected: { label: "Proposal rejected", help: "When a customer declines a proposal or estimate.", types: ["quote_rejected", "estimate_declined"] },
  proposal_viewed: { label: "Proposal viewed", help: "When a customer opens a proposal or estimate.", types: ["quote_viewed", "proposal_viewed"] },
  proposal_changes: { label: "Changes requested", help: "When a customer asks for changes to a proposal or estimate.", types: ["quote_change_request", "change_requested"] },
  change_order_viewed: { label: "Change order viewed", help: "When a customer opens a change order.", types: ["change_order_viewed"] },
  change_order_accepted: { label: "Change order accepted", help: "When a customer accepts a change order.", types: ["change_order_accepted"] },
  invoice_viewed: { label: "Invoice viewed", help: "When a customer opens an invoice.", types: ["invoice_viewed"] },
  invoice_paid: { label: "Invoice paid", help: "When an invoice is paid in full, or a deposit or payment comes in.", types: ["invoice_paid", "deposit_paid", "payment_received"] },
  offline_payment: { label: "Will pay another way", help: "When a customer says on their invoice link that they'll pay by check, cash or another way.", types: ["invoice_offline_requested"] },
  payment_problem: { label: "Payment problem", help: "When a payment fails or a customer pays more than is owed online.", types: ["payment_failed", "online_payment_failed", "online_overpaid"] },
  financing: { label: "Financing", help: "When a customer opens financing on a proposal, or Acorn sends a status update.", types: ["financing_opened", "financing"] },
  message_received: { label: "Message received", help: "When a customer sends a text.", types: ["sms_received"] },
} as const;

export type NotifyEvent = keyof typeof NOTIFY_EVENTS;
export const NOTIFY_EVENT_KEYS = Object.keys(NOTIFY_EVENTS) as NotifyEvent[];

/** The event an Activity type belongs to, if any. */
export function eventOfType(type: string): NotifyEvent | null {
  for (const k of NOTIFY_EVENT_KEYS) if ((NOTIFY_EVENTS[k].types as readonly string[]).includes(type)) return k;
  return null;
}

/** Defaults for someone who never changed a setting: in the bell only. */
export const DEFAULT_PREF = { inApp: true, email: false, text: false };

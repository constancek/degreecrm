"use client";

import { bookPlanVisitAction, cancelPlanAction, planPaymentAction, planVisitDoneAction, renewPlanAction, savePlanTemplateAction, startPlanAction, undoPlanPaymentAction } from "@/app/(crm)/customer-actions";
import { ActionButton } from "@/components/ui/action-button";
import { Field, FormDialog } from "@/components/ui/form-dialog";
import type { PlanBilling, Trade } from "@/generated/prisma/enums";
import { PAY_METHODS, PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { TRADES } from "@/lib/stages";

const link = "text-sm text-brand underline disabled:opacity-50 pointer-coarse:py-2";

export function PlanVisitButtons({ id, leadId }: { id: string; leadId: string | null }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1">
      {leadId ? (
        <a href={`/leads/${leadId}`} className={link}>
          Open lead
        </a>
      ) : (
        <ActionButton className={link} ask="Start a lead for this visit? You'll book the time from the lead, and the usual booking texts apply." action={() => bookPlanVisitAction(id)}>
          Book it
        </ActionButton>
      )}
      <ActionButton className={link} action={() => planVisitDoneAction(id, true)}>
        Mark done
      </ActionButton>
    </span>
  );
}
export const UndoVisitDone = ({ id }: { id: string }) => (
  <ActionButton className={link} action={() => planVisitDoneAction(id, false)}>
    Not done
  </ActionButton>
);

export function PlanPayButton({ billId, amount, today }: { billId: string; amount: string; today: string }) {
  return (
    <FormDialog button="Record payment" title={`Record ${amount} received`} className={link} submit="Record payment" action={planPaymentAction.bind(null, billId)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Received" name="paidOn" type="date" required max={today} defaultValue={today} />
        <label>
          <span className="label">How</span>
          <select name="method" className="input">
            {PAY_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAY_METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <Field label="Check # or note" name="reference" wide maxLength={120} />
      </div>
    </FormDialog>
  );
}
export const UndoPlanPayment = ({ billId }: { billId: string }) => (
  <ActionButton className={link} ask="Remove this payment?" action={() => undoPlanPaymentAction(billId)}>
    Remove
  </ActionButton>
);
export const RenewPlanButton = ({ id, until }: { id: string; until: string }) => (
  <ActionButton ask={`Renew until ${until} at the plan's current price? This adds the next year's bills and visits. Nothing is charged or sent.`} action={() => renewPlanAction(id)}>
    Renew for a year
  </ActionButton>
);
export const CancelPlanButton = ({ id, name }: { id: string; name: string }) => (
  <ActionButton className={link} ask={`Cancel ${name}? Bills not due yet and unbooked visits go away.`} action={() => cancelPlanAction(id)}>
    Cancel plan
  </ActionButton>
);

export function StartPlanButton({ customerId, templates, properties, today }: { customerId: string; templates: { id: string; label: string }[]; properties: { id: string; street: string }[]; today: string }) {
  return (
    <FormDialog button="Start a plan" title="Start a plan" submit="Start plan" action={startPlanAction.bind(null, customerId)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="label">Plan</span>
          <select name="templateId" className="input">
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Address</span>
          <select name="propertyId" className="input">
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.street}
              </option>
            ))}
          </select>
        </label>
        <Field label="Starts" name="startsOn" type="date" required defaultValue={today} />
        <Field label="Notes" name="notes" wide maxLength={2000} />
      </div>
      <p className="text-sm text-gray-600">Runs 12 months. Nothing is charged: you record payments as they come in.</p>
    </FormDialog>
  );
}

export type TemplateRow = { id: string; name: string; description: string; trade: Trade; priceCents: number; billing: PlanBilling; visitsPerYear: number; active: boolean };
export function TemplateButton({ template: t }: { template?: TemplateRow }) {
  return (
    <FormDialog button={t ? "Edit" : "New plan type"} title={t ? `Edit ${t.name}` : "New plan type"} className={t ? link : "btn-primary"} action={savePlanTemplateAction.bind(null, t?.id)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Plan name" name="name" wide required maxLength={120} defaultValue={t?.name} />
        <label>
          <span className="label">Trade</span>
          <select name="trade" className="input" defaultValue={t?.trade}>
            {TRADES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <Field label="Visits a year" name="visitsPerYear" type="number" min={0} max={12} required defaultValue={t?.visitsPerYear ?? 2} />
        <Field label="Price ($)" name="price" inputMode="decimal" required defaultValue={t ? (t.priceCents / 100).toFixed(2) : ""} />
        <label>
          <span className="label">Billed</span>
          <select name="billing" className="input" defaultValue={t?.billing}>
            <option value="yearly">Every year</option>
            <option value="monthly">Every month</option>
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className="label">What&apos;s included</span>
          <textarea name="description" rows={3} maxLength={2000} className="input" defaultValue={t?.description} />
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={t?.active ?? true} /> Can be sold
        </label>
      </div>
      {t && <p className="text-sm text-gray-600">Customers already on it keep their price until they renew.</p>}
    </FormDialog>
  );
}

// The customer's change requests on a proposal, with DripJobs' Confirm ("we're working on it") and Resolve (done, with a
// message the customer sees on the proposal). Both email the customer when the company may email them.

import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { formatDateTime } from "@/lib/format";
import { answerChangeRequestAction } from "@/app/(crm)/quote-actions";

type Request = { id: string; request: string; status: string; reply: string; createdAt: Date };

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Pending", tone: "bg-amber-100 text-amber-900" },
  confirmed: { label: "Confirmed", tone: "bg-blue-100 text-blue-900" },
  resolved: { label: "Resolved", tone: "bg-emerald-100 text-emerald-900" },
};

export function ChangeRequestList({ quoteId, requests, readOnly }: { quoteId: string; requests: Request[]; readOnly?: boolean }) {
  return (
    <ul aria-label="Change requests" className="space-y-2">
      {requests.map((r) => {
        const st = STATUS[r.status] ?? STATUS.pending!;
        return (
          <li key={r.id} className="rounded-lg border border-amber-200 bg-white p-3 text-sm text-gray-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st.tone}`}>{st.label}</span>
              <span className="text-xs text-gray-500">{formatDateTime(r.createdAt)}</span>
            </div>
            <p className="mt-2 whitespace-pre-line">{r.request}</p>
            {r.reply && <p className="mt-2 rounded-md bg-gray-50 p-2 text-gray-700">Our reply: {r.reply}</p>}
            {!readOnly && r.status !== "resolved" && (
              <div className="mt-3 flex flex-wrap gap-2">
                {r.status === "pending" && (
                  <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Confirm change request from ${formatDateTime(r.createdAt)}`} action={answerChangeRequestAction.bind(null, quoteId, r.id, "confirm", undefined, undefined)}>
                    Confirm
                  </ActionButton>
                )}
                <FormDialog button="Resolve" className="btn-secondary px-2 py-1 text-xs" title="Resolve change request" submit="Resolve" action={answerChangeRequestAction.bind(null, quoteId, r.id, "resolve")}>
                  <p className="text-sm text-gray-600">The customer sees this message on the proposal and gets it by email.</p>
                  <label className="label" htmlFor={`reply-${r.id}`}>
                    Message to the customer
                  </label>
                  <textarea id={`reply-${r.id}`} name="reply" rows={4} className="input" defaultValue="We've made the changes you asked for." />
                </FormDialog>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

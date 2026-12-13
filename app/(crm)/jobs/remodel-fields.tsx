import { JOB_STATUS_LABEL, REMODEL_STATUSES } from "@/lib/job-labels";
import type { JobStatus } from "@/generated/prisma/enums";

export type JobFieldValues = {
  title: string;
  status: JobStatus;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  contractCents: number;
  materialsBudgetCents: number;
  startDate: string;
  endDate: string;
  notes: string;
};

const dollars = (c?: number) => (c ? (c / 100).toFixed(2) : "");

/** Shared by New job and Edit job. `fixedCustomer`: the job is for a customer already on file, whose details are edited on their page. */
export function RemodelJobFields({ job, fixedCustomer }: { job?: JobFieldValues; fixedCustomer?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="sm:col-span-2">
        <span className="label">Job name</span>
        <input name="title" defaultValue={job?.title} className="input" placeholder="e.g. Maple St kitchen" required maxLength={200} />
      </label>
      {fixedCustomer ? (
        <div className="text-sm">
          <span className="label">Customer</span>
          <p className="py-2">{job?.customerName}</p>
        </div>
      ) : (
        <label>
          <span className="label">Customer</span>
          <input name="customerName" defaultValue={job?.customerName} className="input" placeholder={job ? undefined : "Same as the job name if blank"} />
        </label>
      )}
      <label>
        <span className="label">Status</span>
        <select name="status" defaultValue={job?.status ?? "scheduled"} className="input">
          {REMODEL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {JOB_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      {!fixedCustomer && (
        <>
          <label>
            <span className="label">Customer phone</span>
            <input name="customerPhone" type="tel" defaultValue={job?.customerPhone} className="input" />
          </label>
          <label>
            <span className="label">Customer email</span>
            <input name="customerEmail" type="email" defaultValue={job?.customerEmail} className="input" />
          </label>
        </>
      )}
      <label className="sm:col-span-2">
        <span className="label">Job address</span>
        <input name="street" defaultValue={job?.street} className="input" placeholder="Street" />
      </label>
      <div className="grid grid-cols-[1fr_4rem_6rem] gap-2 sm:col-span-2">
        <label>
          <span className="label">City</span>
          <input name="city" defaultValue={job?.city ?? "Cincinnati"} className="input" />
        </label>
        <label>
          <span className="label">State</span>
          <input name="state" defaultValue={job?.state ?? "OH"} maxLength={2} className="input" />
        </label>
        <label>
          <span className="label">ZIP</span>
          <input name="zip" defaultValue={job?.zip} inputMode="numeric" className="input" />
        </label>
      </div>
      <label>
        <span className="label">Contract price ($)</span>
        <input name="contract" defaultValue={dollars(job?.contractCents)} inputMode="decimal" className="input" />
      </label>
      <label>
        <span className="label">Materials budget ($)</span>
        <input name="materialsBudget" defaultValue={dollars(job?.materialsBudgetCents)} inputMode="decimal" className="input" />
        <span className="mt-1 block text-xs text-gray-500">Purchase orders are compared against this.</span>
      </label>
      <label>
        <span className="label">Start</span>
        <input name="startDate" type="date" defaultValue={job?.startDate} className="input" />
      </label>
      <label>
        <span className="label">Target finish</span>
        <input name="endDate" type="date" defaultValue={job?.endDate} className="input" />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Notes</span>
        <textarea name="notes" defaultValue={job?.notes} rows={3} className="input" />
      </label>
    </div>
  );
}

"use client";

import { useState } from "react";

/** Invoices -> New invoice: put it on a job, or make the customer and job in the same step (DripJobs "Create New Invoice"). */
export function NewInvoiceFields({ jobs, salespeople, me }: { jobs: { id: string; label: string }[]; salespeople: { id: string; name: string }[]; me: string }) {
  const [jobId, setJobId] = useState("");
  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">Job</span>
        <select name="jobId" className="input" value={jobId} onChange={(e) => setJobId(e.target.value)}>
          <option value="">New job (fill in below)</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
        </select>
      </label>
      {!jobId && (
        <fieldset className="space-y-3">
          <legend className="font-semibold">New job</legend>
          <label className="block">
            <span className="label">Job name</span>
            <input name="title" className="input" required maxLength={200} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              <span className="label">Customer name</span>
              <input name="customerName" className="input" maxLength={200} />
            </label>
            <label>
              <span className="label">E-mail</span>
              <input name="customerEmail" type="email" className="input" maxLength={200} />
            </label>
            <label>
              <span className="label">Phone</span>
              <input name="customerPhone" type="tel" className="input" maxLength={40} />
            </label>
          </div>
          <label className="block">
            <span className="label">Job address</span>
            <input name="street" className="input" maxLength={200} placeholder="Street" />
          </label>
          <div className="grid grid-cols-[1fr_5rem_7rem] gap-3">
            <label>
              <span className="label">City</span>
              <input name="city" className="input" maxLength={100} />
            </label>
            <label>
              <span className="label">State</span>
              <input name="state" className="input" maxLength={2} placeholder="OH" />
            </label>
            <label>
              <span className="label">Zip</span>
              <input name="zip" className="input" maxLength={10} />
            </label>
          </div>
        </fieldset>
      )}
      <label className="block">
        <span className="label">Salesperson</span>
        <select name="salespersonId" className="input" defaultValue={salespeople.some((u) => u.id === me) ? me : ""}>
          <option value="">Nobody</option>
          {salespeople.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

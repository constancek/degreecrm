"use client";

import { useState } from "react";
import { JOB_FREQUENCIES, jobFrequencyLabel, serviceDate } from "@/lib/job-repeat";
import { formatYmd } from "@/lib/format";
import { isYmd } from "@/lib/ymd";

export type RepeatValues = { frequency: string; firstOn: string; endsOn: string; price: string; leadDays: number };

/** DripJobs' Type / Service frequency / First service, with the dates they give. */
export function JobRepeatFields({ on, v }: { on: boolean; v: RepeatValues }) {
  const [recurring, setRecurring] = useState(on);
  const [frequency, setFrequency] = useState(v.frequency);
  const [firstOn, setFirstOn] = useState(v.firstOn);
  return (
    <>
      <label className="block">
        <span className="label">Type</span>
        <select name="type" value={recurring ? "recurring" : "one_time"} onChange={(e) => setRecurring(e.target.value === "recurring")} className="input mt-1 w-full">
          <option value="one_time">One time</option>
          <option value="recurring">Recurring</option>
        </select>
      </label>
      {!recurring && on && <p className="text-sm text-gray-600">No more jobs are made. The ones already here stay.</p>}
      {recurring && (
        <>
          <label className="block">
            <span className="label">Service frequency</span>
            <select name="frequency" value={frequency} onChange={(e) => setFrequency(e.target.value)} className="input mt-1 w-full">
              {JOB_FREQUENCIES.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">First service</span>
              <input type="date" name="firstOn" required value={firstOn} onChange={(e) => setFirstOn(e.target.value)} className="input mt-1 w-full" />
            </label>
            <label className="block">
              <span className="label">Last day (optional)</span>
              <input type="date" name="endsOn" defaultValue={v.endsOn} className="input mt-1 w-full" />
            </label>
            <label className="block">
              <span className="label">Price of each job ($)</span>
              <input name="price" inputMode="decimal" defaultValue={v.price} className="input mt-1 w-full" />
            </label>
            <label className="block">
              <span className="label">Make it (days before)</span>
              <input type="number" name="leadDays" min={0} max={90} required defaultValue={v.leadDays} className="input mt-1 w-full" />
            </label>
          </div>
          {isYmd(firstOn) && (
            <p className="text-sm text-gray-600">
              {jobFrequencyLabel(frequency)}: {[0, 1, 2, 3].map((n) => formatYmd(serviceDate(firstOn, frequency, n))).join(", ")}…
            </p>
          )}
          <p className="text-xs text-gray-600">Each service becomes its own job with this customer, address, crew, labels and checklist. Nothing is invoiced on its own; job drips and reminders run as for any job.</p>
        </>
      )}
    </>
  );
}

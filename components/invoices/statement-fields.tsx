"use client";

import { useState } from "react";

/** Current (open invoices) or a date range, like DripJobs' statement picker. */
export function StatementFields({ today, monthStart }: { today: string; monthStart: string }) {
  const [kind, setKind] = useState("current");
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="label">Statement</span>
        <select name="kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="current">Current (only shows open invoices)</option>
          <option value="range">Date range (shows all invoices for the period)</option>
        </select>
      </label>
      {kind === "range" && (
        <div className="flex flex-wrap items-end gap-2">
          <label>
            <span className="label">From</span>
            <input type="date" name="fromOn" className="input" required defaultValue={monthStart} max={today} />
          </label>
          <span className="pb-2">to</span>
          <label>
            <span className="label">To</span>
            <input type="date" name="toOn" className="input" required defaultValue={today} />
          </label>
        </div>
      )}
    </div>
  );
}

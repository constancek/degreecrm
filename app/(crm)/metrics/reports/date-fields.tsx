"use client";

import { useState } from "react";
import { DATE_RANGES } from "@/lib/sales-list";

/** The date range of a report; the two date boxes show only for custom dates. */
export function DateFields({ range, from, to }: { range: string; from: string; to: string }) {
  const [value, setValue] = useState(range || "any");
  return (
    <>
      <label>
        <span className="label">Dates</span>
        <select name="range" value={value} onChange={(e) => setValue(e.target.value)} className="input">
          {DATE_RANGES.map(([k, label]) => (
            <option key={k} value={k || "any"}>
              {label}
            </option>
          ))}
          <option value="custom">Custom dates</option>
        </select>
      </label>
      {value === "custom" && (
        <>
          <label>
            <span className="label">From</span>
            <input type="date" name="from" required defaultValue={from} className="input" />
          </label>
          <label>
            <span className="label">To</span>
            <input type="date" name="to" required defaultValue={to} className="input" />
          </label>
        </>
      )}
    </>
  );
}

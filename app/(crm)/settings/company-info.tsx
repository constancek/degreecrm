"use client";

import { useState } from "react";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { saveCompanyInfoAction } from "./company-info-actions";

type Info = {
  id: string;
  name: string;
  shortName: string;
  legalName: string;
  color: string;
  businessType: string;
  licenseNumber: string;
  phone: string;
  tax: string;
  taxRegNumber: string;
  showTaxReg: boolean;
  address: string;
  billingName: string;
  billingAddress: string;
};

/** Bulldog's company information: details, tax registration, addresses. */
export function CompanyInfoSettings({ company: c, types }: { company: Info; types: readonly string[] }) {
  const { state, pending, onSubmit } = useKeepForm(saveCompanyInfoAction.bind(null, c.id));
  const [same, setSame] = useState(!c.billingAddress);
  const field = (name: keyof Info, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="label">{label}</span>
      <input name={name} className="input" defaultValue={String(c[name])} {...props} />
    </label>
  );
  return (
    <form onSubmit={onSubmit} aria-label={`${c.name}: company information`} className="card space-y-5 p-4">
      <h2 className="font-semibold">{c.name}: company information</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {field("name", "Company name", { required: true, maxLength: 100 })}
        {field("shortName", "Short name", { required: true, maxLength: 20 })}
        {field("legalName", "Legal name, printed on PDFs and agreements", { maxLength: 150, placeholder: c.name })}
        {field("color", "Accent colour (proposals, PDFs, this menu)", { type: "color", className: "input h-10 p-1" })}
        {field("businessType", "Business type", { maxLength: 60, list: "business-types" })}
        {field("licenseNumber", "License number, printed on PDFs", { maxLength: 60 })}
        {field("phone", "Phone", { type: "tel" })}
        {field("tax", "Sales tax rate for new proposals (%)", { inputMode: "decimal" })}
      </div>
      <datalist id="business-types">
        {types.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <p className="text-sm text-gray-600">Times in the CRM are Eastern time.</p>

      <fieldset className="space-y-3">
        <legend className="font-semibold">Tax information</legend>
        <div className="max-w-md">{field("taxRegNumber", "Tax registration number", { maxLength: 60 })}</div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="showTaxReg" defaultChecked={c.showTaxReg} /> Show the tax registration number on invoices
        </label>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-semibold">Addresses</legend>
        <label className="block max-w-md">
          <span className="label">Company address, printed on invoices and proposals</span>
          <textarea name="address" rows={3} maxLength={300} className="input" defaultValue={c.address} placeholder={"Street\nSuite\nCity, State ZIP"} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="billingSame" checked={same} onChange={(e) => setSame(e.target.checked)} /> Payments go to the same address
        </label>
        {!same && (
          <div className="max-w-md space-y-3">
            {field("billingName", "Billing company name", { maxLength: 150, placeholder: c.legalName || c.name })}
            <label className="block">
              <span className="label">Billing address, printed as &quot;Remit to&quot; on invoices</span>
              <textarea name="billingAddress" rows={3} maxLength={300} className="input" defaultValue={c.billingAddress} />
            </label>
          </div>
        )}
      </fieldset>

      <ErrorText text={state?.error} />
      {state?.ok && (
        <p role="status" className="text-sm text-emerald-700">
          {state.ok}
        </p>
      )}
      <button className="btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

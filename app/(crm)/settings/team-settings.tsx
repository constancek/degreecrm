"use client";

import { useState } from "react";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { addStaffAction, updateStaffAction } from "./actions";

type Person = { id: string; name: string; email: string; role: "owner" | "tech" | "office"; companyIds: string[]; active: boolean; detail: string };
type Company = { id: string; name: string };
const ROLE = { owner: "Owner", tech: "Tech", office: "Office" };

/** Who can sign in and what they can do. Owner only. */
export function TeamSettings({ people, companies }: { people: Person[]; companies: Company[] }) {
  const [added, setAdded] = useState(0);
  return (
    <section className="card p-4">
      <h2 className="font-semibold">Team</h2>
      <p className="mt-1 text-sm text-gray-600">
        Everyone signs in with Google using the address you add here. Techs see their visits and calendar. Office staff run leads, jobs, purchase orders, crew and invoices for the companies you pick, but not settings, full SSNs or bank numbers, crew payments, or
        deleting jobs.
      </p>
      <ul className="mt-2 divide-y text-sm">
        {people.map((p) => (
          <PersonRow key={p.id} person={p} companies={companies} />
        ))}
      </ul>
      <AddForm key={added} companies={companies} onAdded={() => setAdded((n) => n + 1)} />
    </section>
  );
}

function PersonRow({ person: p, companies }: { person: Person; companies: Company[] }) {
  const where = p.role === "office" ? ` (${companies.filter((c) => p.companyIds.includes(c.id)).map((c) => c.name).join(" and ") || "no company"})` : "";
  const line = (
    <span className={p.active ? "" : "text-gray-500"}>
      <span className="font-medium">{p.name}</span> <span className="break-all text-gray-600">{p.email}</span>
      <span className="block text-gray-500">{p.active ? `${ROLE[p.role]}${where}, ${p.detail}` : "Sign-in is off"}</span>
    </span>
  );
  const { state, pending, onSubmit } = useKeepForm(updateStaffAction.bind(null, p.id));
  if (p.role === "owner") return <li className="py-2">{line}</li>;
  return (
    <li className="py-2">
      <details>
        <summary className="cursor-pointer">
          <span className="inline-block max-w-[calc(100%-1.5rem)] align-top">{line}</span>
        </summary>
        <form onSubmit={onSubmit} aria-label={`Access for ${p.name}`} className="mt-3 space-y-3 pb-2 pl-4">
          <Access companies={companies} role={p.role} companyIds={p.companyIds} />
          <label className="flex min-h-9 items-center gap-2">
            <input type="checkbox" name="active" defaultChecked={p.active} /> Can sign in
          </label>
          <ErrorText text={state?.error} />
          {state?.ok && (
            <p role="status" className="text-emerald-700">
              {state.ok}
            </p>
          )}
          <button className="btn-secondary" disabled={pending}>
            {pending ? "Saving…" : "Save access"}
          </button>
        </form>
      </details>
    </li>
  );
}

function Access({ companies, role: initial, companyIds }: { companies: Company[]; role: "tech" | "office"; companyIds: string[] }) {
  const [role, setRole] = useState(initial);
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 text-sm">
      <label>
        <span className="label">Role</span>
        <select name="role" className="input w-40" value={role} onChange={(e) => setRole(e.target.value as "tech" | "office")}>
          <option value="tech">Tech</option>
          <option value="office">Office</option>
        </select>
      </label>
      {role === "office" && (
        <fieldset className="flex flex-wrap gap-x-4">
          <legend className="label">Works in</legend>
          {companies.map((c) => (
            <label key={c.id} className="flex min-h-9 items-center gap-2">
              <input type="checkbox" name="companyIds" value={c.id} defaultChecked={initial === "office" && companyIds.includes(c.id)} /> {c.name}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

function AddForm({ companies, onAdded }: { companies: Company[]; onAdded: () => void }) {
  const [done, setDone] = useState(false);
  const { state, pending, onSubmit } = useKeepForm(addStaffAction, () => setDone(true));
  if (done && state?.ok) {
    return (
      <div className="mt-4 space-y-2 border-t pt-4 text-sm">
        <p role="status" className="text-emerald-700">
          {state.ok}
        </p>
        <button type="button" className="btn-secondary" onClick={onAdded}>
          Add someone else
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} aria-label="Add someone" className="mt-4 space-y-3 border-t pt-4">
      <h3 className="text-sm font-semibold">Add someone</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Name</span>
          <input name="name" className="input" autoComplete="off" required />
        </label>
        <label>
          <span className="label">Google sign-in email</span>
          <input name="email" type="email" className="input" autoComplete="off" required />
        </label>
      </div>
      <Access companies={companies} role="tech" companyIds={[]} />
      <ErrorText text={state?.error} />
      <button className="btn-primary" disabled={pending}>
        {pending ? "Adding…" : "Add to the team"}
      </button>
    </form>
  );
}

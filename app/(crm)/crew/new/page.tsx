import type { Metadata } from "next";
import Link from "next/link";
import { companyScope } from "@/lib/company-scope";
import { InviteForm } from "../crew-parts";

export const metadata: Metadata = { title: "Add crew member" };

export default async function NewCrewPage() {
  const { companies, current } = await companyScope();
  return (
    <div className="mx-auto w-full max-w-2xl p-4">
      <Link href="/crew" className="text-sm text-brand hover:underline">
        ← Crew
      </Link>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">Add crew member</h1>
      <p className="text-sm text-gray-600">Contractors get a private link to fill in their W-9, photo ID, agreement and how they want to be paid.</p>
      <InviteForm companies={companies.map(({ id, name }) => ({ id, name }))} currentId={current.id} />
    </div>
  );
}

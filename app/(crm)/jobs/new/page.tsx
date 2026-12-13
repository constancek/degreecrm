import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { NewJobForm } from "../remodel-parts";

export const metadata: Metadata = { title: "New job" };

export default async function NewJobPage() {
  const { current } = await companyScope();
  // Degree jobs start from a signed estimate.
  if (current.kind === "service") redirect("/leads/new");
  return (
    <div className="mx-auto w-full max-w-2xl p-4">
      <Link href="/jobs" className="text-sm text-brand hover:underline">
        ← Jobs
      </Link>
      <h1 className="mt-1 text-lg font-semibold">New {current.shortName} job</h1>
      <NewJobForm companyId={current.id} />
    </div>
  );
}

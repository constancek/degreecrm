import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { formatPhone } from "@/lib/phone";
import { getCustomer } from "@/lib/services/customers";
import { listChecklistTemplates } from "@/lib/services/work";
import { NewJobForm } from "../remodel-parts";

export const metadata: Metadata = { title: "New job" };

export default async function NewJobPage({ searchParams }: PageProps<"/jobs/new">) {
  const { user, current: picked, companies } = await companyScope();
  const { customer: customerId } = await searchParams;
  // From a customer's page it's always a remodel job, whichever company the header is on.
  const customer = typeof customerId === "string" ? await getCustomer(user, customerId).catch(() => null) : null;
  const current = customer ? (companies.find((c) => c.kind === "remodel") ?? picked) : picked;
  // Degree jobs start from a signed estimate.
  if (current.kind === "service") redirect("/leads/new");
  const p = customer?.properties[0];
  const templates = await listChecklistTemplates(user, current.id);
  return (
    <div className="mx-auto w-full max-w-2xl p-4">
      <Link href="/jobs" className="text-sm text-brand hover:underline">
        ← Jobs
      </Link>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">New {current.shortName} job</h1>
      <NewJobForm
        companyId={current.id}
        customerId={customer?.id}
        templates={templates.map((t) => ({ id: t.id, name: t.name, jobTitle: t.jobTitle, jobNotes: t.jobNotes, materialsBudgetCents: t.materialsBudgetCents, itemCount: t.items.length, labelNames: t.labels.map((l) => l.name) }))}
        job={
          customer
            ? { title: "", status: "scheduled", customerName: customer.name, customerPhone: formatPhone(customer.phone), customerEmail: customer.email ?? "", street: p?.street ?? "", city: p?.city ?? "Cincinnati", state: p?.state ?? "OH", zip: p?.zip ?? "", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" }
            : undefined
        }
      />
    </div>
  );
}

import type { Metadata } from "next";
import { companyScope } from "@/lib/company-scope";
import { RemodelJobs } from "./remodel-jobs";
import { ServiceJobs } from "./service-jobs";

export const metadata: Metadata = { title: "Jobs" };

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const { user, current } = await companyScope();
  const sp = await searchParams;
  if (current.kind === "service") return <ServiceJobs user={user} show={String(sp.show ?? "open")} q={String(sp.q ?? "")} />;
  return <RemodelJobs user={user} companyId={current.id} show={String(sp.show ?? "open")} q={String(sp.q ?? "")} />;
}

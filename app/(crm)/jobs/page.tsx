import type { Metadata } from "next";
import { companyScope } from "@/lib/company-scope";
import { RemodelJobs } from "./remodel-jobs";
import { ServiceJobs } from "./service-jobs";

export const metadata: Metadata = { title: "Jobs" };

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const { user, current } = await companyScope();
  if (current.kind === "service") return <ServiceJobs user={user} />;
  const sp = await searchParams;
  return <RemodelJobs user={user} companyId={current.id} show={String(sp.show ?? "open")} q={String(sp.q ?? "")} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { RemodelJob, jobTab } from "./remodel-job";
import { ServiceJob } from "./service-job";

export const metadata: Metadata = { title: "Job" };

export default async function JobPage({ params, searchParams }: PageProps<"/jobs/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const job = await db.job.findUnique({ where: { id }, select: { leadId: true } });
  if (!job) notFound();
  // Each of these does its own access check.
  return job.leadId ? <ServiceJob user={user} id={id} /> : <RemodelJob user={user} id={id} tab={jobTab((await searchParams).tab)} />;
}

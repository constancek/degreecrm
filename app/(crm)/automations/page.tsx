import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { automationEditorData } from "@/lib/services/automations";
import { COUNTS_AS, listPipelines } from "@/lib/services/pipelines";
import { AutomationSettings } from "../settings/automations";
import { PipelineSettings } from "../settings/pipelines";

export const metadata: Metadata = { title: "Automations" };

/** The current company's automations (and Bulldog's own pipelines), one menu click away. Owner only. */
export default async function AutomationsPage() {
  const { user, current } = await companyScope();
  if (user.role !== "owner") redirect(current.kind === "remodel" ? "/sales" : "/pipeline");
  const [data, pipelines] = await Promise.all([automationEditorData(user, current.id), current.kind === "remodel" ? listPipelines(user, current.id, { includeArchived: true }) : Promise.resolve(null)]);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Automations</h1>
        <p className="mt-0.5 text-sm text-gray-600">
          Follow-ups that run by themselves when a card reaches a stage: a series of emails or texts spaced out over days, tasks, alerts.{" "}
          {current.kind === "remodel" ? (
            <>
              Make a separate sales pipeline (cabinets, roofing…) below, then give its stages their own follow-ups. Pipelines show as tabs on the{" "}
              <Link href="/sales" className="underline">
                Sales pipeline
              </Link>
              .
            </>
          ) : (
            "They watch the lead pipeline's stages and your own columns."
          )}
        </p>
      </div>
      {pipelines && <PipelineSettings companyId={current.id} name={current.name} pipelines={pipelines} countsAs={COUNTS_AS} />}
      <AutomationSettings companyId={current.id} name={current.name} automations={data.automations} boards={data.boards} labels={data.labels} users={data.users} />
    </div>
  );
}

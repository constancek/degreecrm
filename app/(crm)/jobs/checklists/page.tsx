import type { Metadata } from "next";
import Link from "next/link";
import { companyScope } from "@/lib/company-scope";
import { listJobLabels } from "@/lib/services/job-extras";
import { listChecklistTemplates } from "@/lib/services/work";
import { ChecklistForm } from "./checklist-form";

export const metadata: Metadata = { title: "Saved checklists and job templates" };

export default async function ChecklistsPage() {
  const { user, current } = await companyScope();
  const [templates, labels] = await Promise.all([listChecklistTemplates(user, current.id), listJobLabels(user, current.id)]);
  const labelOptions = labels.map((l) => ({ id: l.id, name: l.name }));
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4">
      <div>
        <Link href="/jobs" className="text-sm text-brand hover:underline">
          ← Jobs
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{current.shortName}: saved checklists and job templates</h1>
        <p className="text-sm text-gray-600">Write one once, then add it to any job, or start a new job from it. Changing it here doesn&apos;t change jobs that already have it.</p>
      </div>
      {templates.map((t) => (
        <ChecklistForm key={t.id + t.updatedAt.toISOString()} companyId={current.id} labels={labelOptions}
          template={{ id: t.id, name: t.name, text: t.items.join("\n"), jobTitle: t.jobTitle, jobNotes: t.jobNotes, materialsBudgetCents: t.materialsBudgetCents, labelIds: t.labels.map((l) => l.id) }}
        />
      ))}
      <ChecklistForm key={`new-${templates.length}`} companyId={current.id} labels={labelOptions} />
    </div>
  );
}

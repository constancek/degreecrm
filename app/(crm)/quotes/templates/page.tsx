import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPct } from "@/lib/quote-math";
import { listQuoteTemplates, listSectionTemplates } from "@/lib/services/quotes";
import { deleteSectionTemplateAction, deleteTemplateAction, templateAction } from "../../quote-actions";

export const metadata: Metadata = { title: "Proposal templates" };

export default async function QuoteTemplatesPage() {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pipeline");
  const [templates, sections] = await Promise.all([listQuoteTemplates(user, current.id), listSectionTemplates(user, current.id)]);
  return (
    <div className="w-full max-w-5xl space-y-6 p-4 sm:p-6">
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
        <Link href="/quotes" className="text-brand hover:underline">
          Proposals
        </Link>
        {" › "}Templates
      </nav>
      <h1 className="text-3xl font-semibold tracking-tight">Proposal templates</h1>
      <p className="text-sm text-gray-600">To make a template, open a proposal and press &quot;Save as template&quot;. The default template is filled in for every new proposal.</p>
      {templates.length === 0 ? (
        <p className="rounded-lg border border-gray-200 bg-white p-6 text-center text-gray-600">No templates yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs tracking-wide text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Deposit</th>
                <th className="px-4 py-3 text-right font-medium">Amount (with optional items)</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {templates.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3">
                    <span className="font-medium">{t.name}</span>
                    {t.isDefault && <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">DEFAULT</span>}
                    {!t.active && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold text-gray-600">INACTIVE</span>}
                    <span className="block text-xs text-gray-500">
                      {t.lines} line{t.lines === 1 ? "" : "s"}, {t.sections} section{t.sections === 1 ? "" : "s"}
                    </span>
                  </td>
                  <td className="px-4 py-3">{formatPct(t.depositBps)}</td>
                  <td className="px-4 py-3 text-right">
                    {formatCents(t.totalCents, { cents: true })}
                    {t.optionsCents > 0 && <span className="text-gray-500"> ({formatCents(t.totalCents + t.optionsCents, { cents: true })})</span>}
                  </td>
                  <td className="px-4 py-3">{formatYmd(t.createdAt.toISOString().slice(0, 10), new Date(0))}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${t.name}`} action={templateAction.bind(null, t.id)}>
                        <label className="block">
                          <span className="label">Name</span>
                          <input name="name" className="input" defaultValue={t.name} required maxLength={120} />
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="active" defaultChecked={t.active} /> Active (can be picked for new proposals)
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="isDefault" defaultChecked={t.isDefault} /> Default for new proposals
                        </label>
                      </FormDialog>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" ask={`Delete the template "${t.name}"? Proposals made from it stay.`} action={deleteTemplateAction.bind(null, t.id)}>
                        Delete
                      </ActionButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section aria-labelledby="sec" className="space-y-3">
        <h2 id="sec" className="text-xl font-semibold">
          Saved custom sections
        </h2>
        <p className="text-sm text-gray-600">Saved from a proposal&apos;s Custom sections tab (&quot;Save this section as a template too&quot;). Copy the text into a new section.</p>
        {sections.length === 0 && <p className="text-sm text-gray-500">None yet.</p>}
        {sections.map((s) => (
          <details key={s.id} className="rounded-lg border border-gray-200 bg-white p-4">
            <summary className="flex cursor-pointer items-center justify-between font-medium">
              {s.title}
              <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" ask={`Delete the saved section "${s.title}"?`} action={deleteSectionTemplateAction.bind(null, s.id)}>
                Delete
              </ActionButton>
            </summary>
            <p className="mt-2 text-sm whitespace-pre-line text-gray-700">{s.body}</p>
          </details>
        ))}
      </section>
    </div>
  );
}

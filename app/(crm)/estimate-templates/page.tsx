import type { Metadata } from "next";
import Link from "next/link";
import { DeleteTemplateButton, RenameTemplateButton } from "@/components/estimates/template-parts";
import { formatCents } from "@/lib/money";
import { proposalEditInput } from "@/lib/services/proposals";
import { listEstimateTemplates } from "@/lib/services/estimate-templates";
import { requireServiceOffice } from "@/lib/session";
import { TRADES } from "@/lib/stages";
import { TIER_LABELS } from "@/lib/tiers";

export const metadata: Metadata = { title: "Estimate templates" };

export default async function EstimateTemplatesPage() {
  await requireServiceOffice();
  const templates = await listEstimateTemplates();
  const categories = [...new Set(templates.map((t) => t.category).filter(Boolean))];
  const groups = new Map<string, typeof templates>();
  for (const t of templates) groups.set(t.category || "No category", [...(groups.get(t.category || "No category") ?? []), t]);
  const trade = (id: string) => TRADES.find((x) => x.id === id)?.label ?? id;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4">
      <div>
        <Link href="/pricebook" className="text-sm text-brand hover:underline">
          ← Price book
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Estimate templates</h1>
        <p className="text-sm text-gray-600">
          Save an estimate as a template from its page (&ldquo;Save as template&rdquo;). Start a new estimate from one on the lead&apos;s &ldquo;New proposal&rdquo; page.
        </p>
      </div>
      {templates.length === 0 && <p className="card p-4 text-sm text-gray-600">No templates yet.</p>}
      {[...groups].map(([g, list]) => (
        <section key={g} aria-label={g} className="card p-4 text-sm">
          <h2 className="text-base font-semibold">{g}</h2>
          <ul className="mt-2 divide-y">
            {list.map((t) => {
              const parsed = proposalEditInput.safeParse(t.data);
              const prices = parsed.success ? parsed.data.options.map((o) => `${TIER_LABELS[o.tier]} ${o.priceCents == null ? "not priced" : formatCents(o.priceCents)}`).join(", ") : "";
              return (
                <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 py-2">
                  <div>
                    <span className="font-medium">{t.name}</span> <span className="text-gray-500">({trade(t.trade)})</span>
                    {prices && <p className="text-gray-600">{prices}</p>}
                    <p className="text-xs text-gray-500">Saved by {t.createdByName || "someone"}</p>
                  </div>
                  <span className="flex gap-2">
                    <RenameTemplateButton id={t.id} name={t.name} category={t.category} categories={categories} />
                    <DeleteTemplateButton id={t.id} name={t.name} />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

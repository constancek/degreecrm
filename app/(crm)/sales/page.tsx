import type { Metadata } from "next";
import Link from "next/link";
import { LabelChips } from "@/components/ops/label-picker";
import { redirect } from "next/navigation";
import * as I from "@/components/ui/icons";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import {
  DEAL_STAGE_HEAD,
  DEAL_STAGE_LABEL,
  OPEN_DEAL_STAGES,
} from "@/lib/deal-stages";
import { initials, timeAgo } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { dealBoard, dealOwners, dealValue } from "@/lib/services/deals";
import { SalesFilterBar } from "@/components/sales/sales-filter-bar";
import { listJobLabels } from "@/lib/services/job-extras";
import {
  dealSources,
  filtersFrom,
  listSavedViews,
} from "@/lib/services/sales-list";
import { createDealAction } from "../deal-actions";
import { MoveDeal } from "./deal-parts";
import { NewDealFields } from "./deal-fields";
import { listLeadSources } from "@/lib/services/lead-sources";
import { customColumns } from "@/lib/services/pipeline-stages";
import {
  COUNTS_AS,
  listPipelines,
  pipelineColumn,
} from "@/lib/services/pipelines";
import { automationEditorData } from "@/lib/services/automations";
import { PipelineDialog } from "../settings/pipelines";
import { NewAutomationButton } from "../settings/automations";

export const metadata: Metadata = { title: "Sales pipeline" };

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "2-digit",
  }).format(d);

/** Bulldog: every open deal as a card in its stage column, from first contact to proposal. */
export default async function SalesPipelinePage({
  searchParams,
}: PageProps<"/sales">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pipeline");
  const sp = await searchParams;
  const pipelines = await listPipelines(user, current.id);
  // `?pipeline=<id>` = one of the owner's own pipelines; none = the built-in sales board.
  const pipeline = pipelines.find((p) => p.id === sp.pipeline) ?? null;
  const owner = user.role === "owner";
  const auto = owner ? await automationEditorData(user, current.id) : null;
  // Automations watching the board on screen.
  const watching =
    auto?.automations.filter((a) =>
      pipeline
        ? a.board === "pipeline" && a.pipelineId === pipeline.id
        : a.board === "deal",
    ) ?? [];
  const [presets, owners, labels, dealSourceList] = await Promise.all([
    listSavedViews(user, current.id, "sales_filters"),
    dealOwners(user, current.id),
    listJobLabels(user, current.id),
    dealSources(user, current.id),
  ]);
  const { filters, preset } = filtersFrom(sp, presets);
  const [deals, sources, custom] = await Promise.all([
    dealBoard(user, current.id, pipeline?.id ?? null, filters),
    listLeadSources(user, current.id),
    pipeline ? Promise.resolve([]) : customColumns(current.id, "deal"),
  ]);
  // Built-in stages with the owner's own columns slotted in after theirs; or the pipeline's own stages.
  const columns = pipeline
    ? pipeline.stages.map((st) => ({
        key: `c:${st.id}`,
        label: st.name,
        head:
          DEAL_STAGE_HEAD[st.after as keyof typeof DEAL_STAGE_HEAD] ??
          "bg-white border-gray-300",
      }))
    : OPEN_DEAL_STAGES.flatMap((stage) => [
        {
          key: stage as string,
          label: DEAL_STAGE_LABEL[stage],
          head: DEAL_STAGE_HEAD[stage],
        },
        ...custom
          .filter((c) => c.after === stage)
          .map((c) => ({
            key: `c:${c.id}`,
            label: c.name,
            head: "bg-white border-gray-300",
          })),
      ]);
  const columnOf = (d: { stage: string; customStageId: string | null }) =>
    pipeline
      ? pipelineColumn(d, pipeline.stages)
      : d.customStageId
        ? `c:${d.customStageId}`
        : d.stage;
  const moveChoices = columns.map((c) => ({ key: c.key, label: c.label }));
  const total = deals.reduce((s, d) => s + dealValue(d), 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">
            {pipeline?.name ?? "Sales Pipeline"}
          </h1>
          <p className="mt-0.5 text-sm text-gray-600">
            Total deals:{" "}
            <span className="font-semibold text-gray-900">{deals.length}</span>
            <span className="mx-2 text-gray-300">|</span>
            Total value:{" "}
            <span className="font-semibold text-gray-900">
              {formatCents(total, { cents: true })}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/sales/list" className="btn-secondary">
            Sales list
          </Link>
          <FormDialog
            button="New Lead"
            title="New lead"
            submit="Add lead"
            className="btn-primary"
            wide
            defaultOpen={sp.new === "1"}
            action={createDealAction.bind(null, current.id, undefined)}
          >
            {pipeline && (
              <input type="hidden" name="pipelineId" value={pipeline.id} />
            )}
            <NewDealFields
              sources={sources.map((s) => s.name)}
              pipelineStages={pipeline?.stages}
            />
          </FormDialog>
        </div>
      </div>
      {sp.error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {String(sp.error)}
        </p>
      )}
      <SalesFilterBar
        path="/sales"
        companyId={current.id}
        f={filters}
        preset={preset}
        presets={presets}
        owners={owners}
        labels={labels}
        sources={dealSourceList}
        keep={{ pipeline: pipeline?.id ?? "" }}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <nav aria-label="Pipelines" className="flex flex-wrap gap-2">
          {[
            { id: null as string | null, name: "Sales pipeline" },
            ...pipelines,
          ].map((p) => {
            const on = (pipeline?.id ?? null) === p.id;
            return (
              <Link
                key={p.id ?? "main"}
                href={p.id ? `/sales?pipeline=${p.id}` : "/sales"}
                aria-current={on ? "page" : undefined}
                className={`rounded-md border px-3 py-1 ${on ? "border-brand bg-brand text-white" : "border-gray-300 bg-white text-gray-700 hover:border-gray-500"}`}
              >
                {p.name}
              </Link>
            );
          })}
        </nav>
        {owner && (
          <PipelineDialog
            companyId={current.id}
            countsAs={COUNTS_AS}
            button="+ New pipeline"
            className="btn-secondary px-3 py-1 text-sm"
            openAfter
          />
        )}
        {owner && pipeline && (
          <PipelineDialog
            companyId={current.id}
            countsAs={COUNTS_AS}
            pipeline={{ ...pipeline }}
            button="Edit stages"
            className="btn-secondary px-3 py-1 text-sm"
          />
        )}
        {auto && (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <Link href="/automations" className="text-gray-700 underline">
              {watching.length
                ? `${watching.length} automation${watching.length === 1 ? "" : "s"} on this board`
                : "No automations on this board"}
            </Link>
            <NewAutomationButton
              companyId={current.id}
              ctx={{
                boards: auto.boards,
                labels: auto.labels,
                users: auto.users,
              }}
              pipelineId={pipeline?.id ?? null}
              button="+ Automation"
              className="btn-secondary px-3 py-1 text-sm"
            />
          </span>
        )}
      </div>

      <div className="mt-4 flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {columns.map((col) => {
          const cards = deals.filter((d) => columnOf(d) === col.key);
          return (
            <section
              key={col.key}
              aria-label={col.label}
              className="flex w-80 shrink-0 flex-col"
            >
              <h2
                className={`flex items-center gap-2 rounded-lg border px-4 py-3 font-semibold text-gray-900 ${col.head}`}
              >
                {col.label}
                <span className="rounded-md border border-gray-200 bg-white px-2 text-sm">
                  {cards.length}
                </span>
              </h2>
              <div className="mt-3 flex flex-1 flex-col gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
                {cards.length === 0 && (
                  <p className="flex flex-col items-center gap-2 py-12 text-center text-gray-500">
                    <I.InvoiceIcon className="size-8 text-gray-300" />
                    No deals
                  </p>
                )}
                {cards.map((d) => (
                  <article
                    key={d.id}
                    className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
                  >
                    <Link
                      href={`/sales/${d.id}`}
                      className="font-semibold text-gray-900 hover:text-brand hover:underline"
                    >
                      {d.title}
                    </Link>
                    <p className="text-xs text-gray-500">
                      {d.source || "No lead source"}
                    </p>
                    <LabelChips labels={d.labels} />
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-gray-50 px-3 py-2 text-sm">
                      {d.appointmentAt ? (
                        <span
                          className={`flex items-center gap-2 ${d.appointmentPast ? "text-rose-600" : "text-gray-800"}`}
                        >
                          <I.CalendarIcon className="size-4" />{" "}
                          {when(d.appointmentAt)}
                        </span>
                      ) : (
                        <Link
                          href={`/sales/${d.id}?schedule=1`}
                          className="flex items-center gap-2 text-brand hover:underline"
                        >
                          <I.CalendarIcon className="size-4" /> Schedule
                        </Link>
                      )}
                      {d.job ? (
                        <Link
                          href={`/jobs/${d.job.id}`}
                          className="text-xs font-medium text-brand underline"
                        >
                          {d.job.status === "estimating"
                            ? `Estimate ${formatCents(dealValue(d), { cents: true })}`
                            : `View job ${d.job.number}`}
                        </Link>
                      ) : (
                        dealValue(d) > 0 && (
                          <span className="text-xs text-gray-600">
                            {formatCents(dealValue(d), { cents: true })}
                          </span>
                        )
                      )}
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-3 text-sm">
                      <Link
                        href={`/customers/${d.customer.id}`}
                        className="flex min-w-0 items-center gap-2 text-gray-700 hover:underline"
                      >
                        <span
                          aria-hidden
                          className="text-[11px] font-bold text-brand"
                        >
                          {initials(d.customer.name)}
                        </span>
                        <span className="truncate">{d.customer.name}</span>
                      </Link>
                      <span className="shrink-0 text-xs text-gray-500">
                        Updated {timeAgo(d.updatedAt)}
                      </span>
                    </div>
                    <div className="mt-2 flex justify-end">
                      <MoveDeal
                        dealId={d.id}
                        title={d.title}
                        column={columnOf(d)}
                        choices={moveChoices}
                      />
                    </div>
                  </article>
                ))}
              </div>
              <p className="mt-2 flex justify-between px-1 text-sm text-gray-600">
                <span>Value:</span>
                <span className="font-medium tabular-nums">
                  {formatCents(
                    cards.reduce((s, d) => s + dealValue(d), 0),
                    { cents: true },
                  )}
                </span>
              </p>
            </section>
          );
        })}
      </div>
    </div>
  );
}

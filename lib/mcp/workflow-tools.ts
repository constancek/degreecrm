// MCP tools for the owner's own pipelines (Bulldog) and automations (both companies). Same services as Settings, so the
// same checks apply: only the owner saves, and what is saved is live immediately (the owner chose that).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { db } from "@/lib/db";
import { ACTION_LABEL, TEMPLATE_FIELDS, actionSchema } from "@/lib/automation-actions";
import { NotFoundError, type Actor } from "@/lib/services/actor";
import { listCompanies } from "@/lib/services/companies";
import { COUNTS_AS, listPipelines, savePipeline, setPipelineArchived } from "@/lib/services/pipelines";
import { deleteAutomation, listAutomations, saveAutomation, setAutomationActive, triggerBoards } from "@/lib/services/automations";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
type Run = <A>(actor: Actor, tool: string, fn: (args: A) => Promise<{ result: unknown; leadId?: string }>) => (args: A) => Promise<ToolResult>;

const company = z.string().describe('Company id or name, e.g. "bulldog" or "Degree of Comfort" (see get_automation_options)');

/** Finds one of the companies this person works in by id, short name or name. */
async function companyOf(actor: Actor, q: string) {
  const all = await listCompanies(actor);
  const k = q.trim().toLowerCase();
  const c = all.find((x) => x.id.toLowerCase() === k || x.shortName.toLowerCase() === k || x.name.toLowerCase() === k) ?? all.find((x) => x.name.toLowerCase().includes(k));
  if (!c) throw new NotFoundError(`No company "${q}". You work in: ${all.map((x) => `${x.name} (${x.id})`).join(", ")}`);
  return c;
}

export function registerWorkflowTools(server: McpServer, actor: Actor, run: Run) {
  server.registerTool(
    "get_automation_options",
    {
      title: "Automation options",
      description:
        "Everything needed to write a pipeline or automation for a company: its boards and their stage keys (use these as stageKey and move_stage.to), " +
        "card labels, people (for tasks and alert emails), the built-in stages a pipeline can use, action types and template fields. Call this first.",
      inputSchema: { company },
      annotations: { readOnlyHint: true },
    },
    run(actor, "get_automation_options", async ({ company: q }: { company: string }) => {
      const c = await companyOf(actor, q);
      const [boards, labels, people] = await Promise.all([
        triggerBoards(actor, c.id),
        db.jobLabel.findMany({ where: { companyId: c.id }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }),
        db.user.findMany({ where: { active: true }, select: { id: true, name: true, role: true, companyIds: true }, orderBy: { name: "asc" } }),
      ]);
      return {
        result: {
          company: { id: c.id, name: c.name, kind: c.kind, hasTextingNumber: c.kind === "service" || Boolean(c.textFrom) },
          boards: boards.map((b) => ({ board: b.board, pipelineId: b.pipelineId, name: b.name, stages: b.stages })),
          labels,
          people: people.filter((p) => p.role === "owner" || p.companyIds.includes(c.id)).map((p) => ({ id: p.id, name: p.name })),
          pipelineCountsAs: c.kind === "remodel" ? COUNTS_AS : "Pipelines are for Bulldog (remodel) only",
          actionTypes: ACTION_LABEL,
          templateFields: TEMPLATE_FIELDS.map((f) => `{${f}}`),
          rules: [
            "An automation runs when a card enters its stage (a stage move, a new card, or moving a deal into a pipeline).",
            "delayMinutes waits before a step; a waiting step is skipped if the card left the stage.",
            "Texts go out 9am-8pm Eastern Mon-Sat and get 'Reply STOP to opt out.' unless they mention STOP.",
            "Discord alerts are for Degree's lead board only. move_stage must stay on the same board and can't be Won.",
            "Automations that move cards can chain at most 3 deep.",
          ],
        },
      };
    }),
  );

  server.registerTool(
    "list_pipelines",
    {
      title: "List pipelines",
      description: "Bulldog's own pipelines (extra sales boards) with their stages (each one is a built-in stage, by name).",
      inputSchema: { company, includeArchived: z.boolean().default(false) },
      annotations: { readOnlyHint: true },
    },
    run(actor, "list_pipelines", async ({ company: q, includeArchived }: { company: string; includeArchived: boolean }) => {
      const c = await companyOf(actor, q);
      return { result: await listPipelines(actor, c.id, { includeArchived }) };
    }),
  );

  server.registerTool(
    "save_pipeline",
    {
      title: "Create or change a pipeline",
      description:
        "Owner only, Bulldog only. Creates a pipeline (no pipelineId) or replaces one's name and stages. Stages are in board order; keep an existing " +
        "stage's id to keep its deals and automations. A stage left out is removed: its deals fall back to the first stage and automations " +
        "on it are switched off. Live as soon as it's saved: confirm the stage list with the user first.",
      inputSchema: {
        company,
        pipelineId: z.string().optional().describe("Leave out to create a new pipeline"),
        name: z.string().describe("Pipeline name, e.g. Roofing"),
        stages: z
          .array(z.object({ id: z.string().optional().describe("Existing stage id (from list_pipelines)"), countsAs: z.string().describe("Which built-in stage (a pipelineCountsAs id, e.g. cold, estimate_scheduled, proposal_sent); the stage takes its name. Each at most once per pipeline.") }))
          .min(1)
          .max(20),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run(actor, "save_pipeline", async (a: { company: string; pipelineId?: string; name: string; stages: { id?: string; countsAs: string }[] }) => {
      const c = await companyOf(actor, a.company);
      const id = await savePipeline(actor, c.id, a.pipelineId ?? null, { name: a.name, stages: a.stages as never });
      return { result: { saved: true, pipeline: (await listPipelines(actor, c.id, { includeArchived: true })).find((p) => p.id === id) } };
    }),
  );

  server.registerTool(
    "archive_pipeline",
    {
      title: "Archive or restore a pipeline",
      description: "Owner only. Archiving hides it from the Sales page and switches off its automations; it needs its open deals moved first. archived=false restores it.",
      inputSchema: { company, pipelineId: z.string(), archived: z.boolean().default(true) },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run(actor, "archive_pipeline", async (a: { company: string; pipelineId: string; archived: boolean }) => {
      const c = await companyOf(actor, a.company);
      await setPipelineArchived(actor, c.id, a.pipelineId, a.archived);
      return { result: { pipelineId: a.pipelineId, archived: a.archived } };
    }),
  );

  server.registerTool(
    "list_automations",
    {
      title: "List automations",
      description: "A company's automations in plain words (trigger, steps, on/off, warnings) with their latest runs.",
      inputSchema: { company },
      annotations: { readOnlyHint: true },
    },
    run(actor, "list_automations", async ({ company: q }: { company: string }) => {
      const c = await companyOf(actor, q);
      return { result: await listAutomations(actor, c.id) };
    }),
  );

  server.registerTool(
    "save_automation",
    {
      title: "Create or change an automation",
      description:
        "Owner only. 'When a card enters <stageKey> on <board>, do <actions>'. Leave out automationId to create one; with it, the automation is replaced. " +
        "board/pipelineId/stageKey come from get_automation_options. It is LIVE as soon as it's saved and texts/emails real customers: show the user the " +
        "exact wording and steps and get a yes before calling. Returns warnings (e.g. no texting number) that the user should hear.",
      inputSchema: {
        company,
        automationId: z.string().optional(),
        name: z.string(),
        active: z.boolean().default(true),
        board: z.enum(["lead", "deal", "pipeline"]).describe("lead = Degree's lead board; deal = Bulldog's built-in Sales pipeline; pipeline = one of Bulldog's own"),
        pipelineId: z.string().optional().describe("Only for board=pipeline"),
        stageKey: z.string().describe("A stage key of that board, e.g. proposal_sent or c:<id>"),
        actions: z.array(actionSchema).min(1).max(10),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    run(actor, "save_automation", async (a: { company: string; automationId?: string; name: string; active: boolean; board: "lead" | "deal" | "pipeline"; pipelineId?: string; stageKey: string; actions: unknown }) => {
      const c = await companyOf(actor, a.company);
      const { automation, warnings } = await saveAutomation(actor, c.id, a.automationId ?? null, { name: a.name, active: a.active, board: a.board, pipelineId: a.pipelineId ?? null, stageKey: a.stageKey, actions: a.actions }, "mcp");
      const view = (await listAutomations(actor, c.id)).find((x) => x.id === automation.id);
      return { result: { saved: true, live: automation.active, automation: view && { id: view.id, name: view.name, trigger: view.trigger, steps: view.steps }, warnings } };
    }),
  );

  server.registerTool(
    "set_automation_active",
    {
      title: "Turn an automation on or off",
      description: "Owner only. Off stops new runs and skips steps still waiting.",
      inputSchema: { company, automationId: z.string(), active: z.boolean() },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run(actor, "set_automation_active", async (a: { company: string; automationId: string; active: boolean }) => {
      const c = await companyOf(actor, a.company);
      await setAutomationActive(actor, c.id, a.automationId, a.active);
      return { result: { automationId: a.automationId, active: a.active } };
    }),
  );

  server.registerTool(
    "delete_automation",
    {
      title: "Delete an automation",
      description: "Owner only. Deletes it and its history; steps still waiting won't happen. Confirm with the user first (turning it off keeps the history).",
      inputSchema: { company, automationId: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    run(actor, "delete_automation", async (a: { company: string; automationId: string }) => {
      const c = await companyOf(actor, a.company);
      await deleteAutomation(actor, c.id, a.automationId);
      return { result: { deleted: a.automationId } };
    }),
  );
}

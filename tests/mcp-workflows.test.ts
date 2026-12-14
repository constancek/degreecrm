import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { db } from "@/lib/db";
import { buildMcpServer } from "@/lib/mcp/server";
import type { StaffActor } from "@/lib/session";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

async function connect(actor: StaffActor) {
  const server = buildMcpServer({ ...actor, via: "mcp" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: object) => {
    const r = (await client.callTool({ name, arguments: args as Record<string, unknown> })) as { isError?: boolean; content: { text: string }[] };
    const text = r.content[0]!.text;
    if (r.isError) throw new Error(text);
    return JSON.parse(text);
  };
  return { client, call };
}

describe("MCP: pipelines and automations", () => {
  it("the owner builds a pipeline and an automation that is live right away", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { client, call } = await connect(owner);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_automation_options", "save_pipeline", "save_automation", "delete_automation"]));
    const saveTool = (await client.listTools()).tools.find((t) => t.name === "save_automation")!;
    expect(JSON.stringify(saveTool.inputSchema)).toContain("text_customer");

    const made = await call("save_pipeline", { company: "bulldog", name: "Roofing", stages: [{ name: "Inspection", countsAs: "cold" }, { name: "Quote out", countsAs: "proposal_sent" }] });
    expect(made.pipeline.stages.map((s: { name: string }) => s.name)).toEqual(["Inspection", "Quote out"]);
    const opts = await call("get_automation_options", { company: "Bulldog Remodel Group" });
    const roofing = opts.boards.find((b: { name: string }) => b.name === "Roofing");
    expect(roofing.stages.map((s: { label: string }) => s.label)).toEqual(["Inspection", "Quote out", "Won (became a job)"]);

    const saved = await call("save_automation", {
      company: "bulldog", name: "Quote follow-up", board: "pipeline", pipelineId: roofing.pipelineId, stageKey: roofing.stages[1].key,
      actions: [{ type: "create_task", title: "Call {first_name}", delayMinutes: 2880 }],
    });
    expect(saved).toMatchObject({ saved: true, live: true, automation: { trigger: "When a card enters Quote out on Roofing", steps: ['Create a task after 2 days: "Call {first_name}"'] } });
    expect(await db.automation.findFirstOrThrow()).toMatchObject({ createdVia: "mcp", active: true });

    await expect(call("save_automation", { company: "bulldog", name: "Bad", board: "deal", stageKey: "warm", actions: [{ type: "fly" }] })).rejects.toThrow();
    await expect(call("list_pipelines", { company: "nowhere" })).rejects.toThrow(/No company/);
    await call("set_automation_active", { company: "bulldog", automationId: saved.automation.id, active: false });
    expect((await call("list_automations", { company: "bulldog" }))[0].active).toBe(false);
    await call("delete_automation", { company: "bulldog", automationId: saved.automation.id });
    expect(await db.automation.count()).toBe(0);
  });

  it("office staff can look but not save; techs don't get the tools", async () => {
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    const { call } = await connect(office);
    expect(await call("list_automations", { company: "bulldog" })).toEqual([]);
    await expect(call("save_pipeline", { company: "bulldog", name: "X", stages: [{ name: "A", countsAs: "cold" }] })).rejects.toThrow(/owner/);
    await expect(call("list_automations", { company: "degree" })).rejects.toThrow(/No company/);
    const tech = await makeUser("tech", "t@x.test");
    const { client } = await connect(tech);
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("save_automation");
  });
});

// Phase 7 part 2: the Jobs List (filters, sorting, paging, export, archive / re-open), saved views and presets shared with
// the Jobs Pipeline, the stage / started / completed dates.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { NO_JOB_FILTERS, jobFiltersQuery, parseJobFilters, pickJobColumns, JOB_VIEWS, type JobFilters } from "@/lib/jobs-list";
import { saveCrew, setJobTeam } from "@/lib/services/crews";
import { createDeal, createDealEstimate } from "@/lib/services/deals";
import { easternYmd } from "@/lib/services/dispatch";
import { jobsExportRows, jobsList, setJobsArchived } from "@/lib/services/jobs-list";
import { createRemodelJob, remodelBoard, setJobColumn, setRemodelStatus, setWorkDates } from "@/lib/services/remodel-jobs";
import { jobFiltersFrom, listSavedViews, saveView } from "@/lib/services/sales-list";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const F = (over: Partial<JobFilters> = {}): JobFilters => ({ ...NO_JOB_FILTERS, ...over });
const input = (title: string, extra: object = {}) => ({
  title, customerName: `${title} Sample`, customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "",
  status: "scheduled" as const, contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "", ...extra,
});

describe("filters and columns from the address", () => {
  it("parses, ignores junk and round-trips", () => {
    const f = parseJobFilters({ pm: "none", crew: "c1", stage: "materials", changed: "last_7", created: "someday", archived: "1", q: " deck " });
    expect(f).toEqual(F({ pm: "none", crew: "c1", stage: "materials", changed: "last_7", archived: true, q: "deck" }));
    expect(parseJobFilters(Object.fromEntries(new URLSearchParams(jobFiltersQuery(f))))).toEqual(f);
    expect(parseJobFilters({ stage: "bogus" }).stage).toBe("");
    expect(pickJobColumns("job,nope,amount,job")).toEqual(["job", "amount"]);
    expect(pickJobColumns("")).toEqual(JOB_VIEWS[0]!.columns);
  });
});

describe("the list", () => {
  it("filters, sorts, pages and totals; hides cancelled jobs and open deals' estimates until asked", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const deck = await createRemodelJob(owner, "bulldog", input("Deck", { contractCents: 500_000, street: "9 Pine St", city: "Mason", state: "OH", zip: "45040", customerPhone: "5135550121" }));
    const bath = await createRemodelJob(owner, "bulldog", input("Bath", { contractCents: 900_000, startDate: "2031-05-01", endDate: "2031-05-09" }));
    const roof = await createRemodelJob(owner, "bulldog", input("Roof"));
    await setRemodelStatus(owner, roof.id, "cancelled");
    const deal = await createDeal(owner, "bulldog", { title: "Attic", customerName: "Al Sample", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", source: "", stage: "cold", valueCents: 0, notes: "" });
    await createDealEstimate(owner, deal.id);
    const crew = await saveCrew(owner, "bulldog", null, { name: "Framing", color: "teal" });
    await setJobTeam(owner, deck.id, { projectManagerId: owner.id, crewId: crew.id });

    const titles = async (f: Partial<JobFilters>, o = {}) => (await jobsList(owner, "bulldog", F(f), o)).rows.map((r) => r.title);
    expect(await titles({}, { sort: "job" })).toEqual(["Bath", "Deck"]);
    expect(await titles({}, { sort: "amount", dir: "asc" })).toEqual(["Deck", "Bath"]);
    expect(await titles({}, { sort: "job", per: 1, page: 2 })).toEqual(["Deck"]);
    expect(await jobsList(owner, "bulldog", F())).toMatchObject({ total: 2, totalCents: 1_400_000, pages: 1 });
    expect(await titles({ stage: "cancelled" })).toEqual(["Roof"]);
    expect(await titles({ stage: "estimating" })).toEqual(["Attic"]);
    expect(await titles({ stage: "scheduled" })).toEqual(["Bath"]);
    expect(await titles({ crew: crew.id })).toEqual(["Deck"]);
    expect(await titles({ crew: "none" })).toEqual(["Bath"]);
    expect(await titles({ pm: owner.id })).toEqual(["Deck"]);
    expect(await titles({ label: "none", source: "none" }, { sort: "job" })).toEqual(["Bath", "Deck"]);
    expect(await titles({ q: "pine" })).toEqual(["Deck"]);
    expect(await titles({ q: "513-555-0121" })).toEqual(["Deck"]);
    expect(await titles({ q: "roof" })).toEqual(["Roof"]);
    expect(await titles({ changed: "today" }, { sort: "job" })).toEqual(["Bath", "Deck"]);
    expect(await titles({ changed: "yesterday" })).toEqual([]);

    const rows = await jobsExportRows(owner, "bulldog", F(), ["job", "address", "pm", "crew", "amount", "stage", "scheduled"], [deck.id, bath.id]);
    expect(rows[0]).toEqual(["Job", "Job address", "Project manager", "Crew", "Amount", "Job stage", "Job scheduled"]);
    expect(rows).toContainEqual([`${deck.number} Deck`, "9 Pine St, Mason, OH 45040", "owner", "Framing", "5000.00", "Project Accepted", ""]);
    expect(rows).toContainEqual([`${bath.number} Bath`, "", "", "", "9000.00", "Project Scheduled", "2031-05-01 to 2031-05-09"]);
  });

  it("is only for people who work at Bulldog", async () => {
    const degree = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(jobsList(degree, "bulldog", F())).rejects.toThrow(/access/);
    await expect(setJobsArchived(degree, "bulldog", ["x"], true)).rejects.toThrow(/access/);
  });

  it("archives off the board and list, and re-opens", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const job = await createRemodelJob(owner, "bulldog", input("Deck"));
    await setJobsArchived(owner, "bulldog", [job.id], true);
    expect((await jobsList(owner, "bulldog", F())).total).toBe(0);
    expect(await remodelBoard(owner, "bulldog", "2031-01-01")).toHaveLength(0);
    expect((await jobsList(owner, "bulldog", F({ archived: true }))).rows[0]).toMatchObject({ archived: true, status: "scheduled" });
    await setJobsArchived(owner, "bulldog", [job.id], false);
    expect((await jobsList(owner, "bulldog", F())).total).toBe(1);
    await expect(setJobsArchived(owner, "bulldog", [], true)).rejects.toThrow(/at least one/);
  });
});

describe("stage and work dates", () => {
  it("stamps the stage only when it changes, and the first day in progress", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const job = await createRemodelJob(owner, "bulldog", input("Deck"));
    const at = () => db.job.findUniqueOrThrow({ where: { id: job.id } });
    const first = await at();
    expect(first).toMatchObject({ stageKey: "accepted", startedAt: null });
    expect(first.stageAt).not.toBeNull();
    await setJobColumn(owner, job.id, "in_progress");
    const going = await at();
    expect(going.stageKey).toBe("in_progress");
    expect(going.startedAt).not.toBeNull();
    await setJobColumn(owner, job.id, "materials");
    await setJobColumn(owner, job.id, "in_progress");
    expect((await at()).startedAt).toEqual(going.startedAt); // the first time counts
    await setRemodelStatus(owner, job.id, "cancelled");
    expect((await at()).stageKey).toBe("cancelled");
  });

  it("corrects the started and completed days", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const job = await createRemodelJob(owner, "bulldog", input("Deck"));
    await setJobColumn(owner, job.id, "in_progress");
    await setJobColumn(owner, job.id, "complete");
    const done = await setWorkDates(owner, job.id, { started: "2026-03-02", completed: "2026-03-06" });
    expect([easternYmd(done.startedAt!), easternYmd(done.completedAt!)]).toEqual(["2026-03-02", "2026-03-06"]);
    await expect(setWorkDates(owner, job.id, { started: "2026-03-07", completed: "2026-03-06" })).rejects.toThrow(/before it started/);
    await expect(setWorkDates(owner, job.id, { started: "2099-01-01", completed: "2099-01-02" })).rejects.toThrow(/hasn't come/);
    await expect(setWorkDates(owner, job.id, { started: "", completed: "" })).rejects.toThrow(/completed/);
  });
});

describe("saved views and presets", () => {
  it("keeps job views apart from the sales ones", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    await saveView(owner, "bulldog", "job_columns", "Mine", { columns: ["job", "crew", "deal"] });
    expect((await listSavedViews(owner, "bulldog", "job_columns"))[0]!.data).toEqual({ columns: ["job", "crew"] });
    expect(await listSavedViews(owner, "bulldog", "sales_columns")).toEqual([]);
    await expect(saveView(owner, "bulldog", "job_columns", "Money", { columns: ["job"] })).rejects.toThrow(/built-in/);
    await expect(saveView(owner, "bulldog", "job_filters", "Empty", {})).rejects.toThrow(/filters first/);
    const p = await saveView(owner, "bulldog", "job_filters", "No crew", { crew: "none", archived: "1" });
    const presets = await listSavedViews(owner, "bulldog", "job_filters");
    expect(jobFiltersFrom({ preset: p.id, crew: "x" }, presets)).toEqual({ preset: p.id, filters: F({ crew: "none", archived: true }) });
    expect(jobFiltersFrom({ crew: "x" }, presets)).toEqual({ preset: "", filters: F({ crew: "x" }) });
  });
});

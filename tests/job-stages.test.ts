// Phase 7 part 1: DripJobs job stages (Project Accepted -> Scheduled -> Materials Pending -> In Progress -> Complete),
// crews, the project manager, and drips on the new stages.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { jobColumn } from "@/lib/job-stages";
import { deleteCrew, listCrews, saveCrew, setJobTeam } from "@/lib/services/crews";
import * as D from "@/lib/services/drips";
import { createRemodelJob, remodelBoard, setJobColumn, setRemodelStatus } from "@/lib/services/remodel-jobs";
import { saveJobEvent } from "@/lib/services/job-schedule";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const jobInput = (extra: object = {}) => ({
  title: "Deck", customerName: "Dee Sample", customerPhone: "5135550109", customerEmail: "", street: "9 Pine", city: "Mason", state: "OH", zip: "",
  status: "scheduled" as const, contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "", ...extra,
});

describe("jobColumn", () => {
  it("places jobs in DripJobs' stages", () => {
    expect(jobColumn({ status: "scheduled", jobStage: null, startDate: null })).toBe("accepted");
    expect(jobColumn({ status: "scheduled", jobStage: null, startDate: "2031-05-01" })).toBe("scheduled");
    expect(jobColumn({ status: "scheduled", jobStage: "materials", startDate: null })).toBe("materials");
    expect(jobColumn({ status: "scheduled", jobStage: "bogus", startDate: null })).toBe("accepted");
    expect(jobColumn({ status: "unscheduled", jobStage: null })).toBe("accepted");
    expect(jobColumn({ status: "in_progress", jobStage: "materials" })).toBe("in_progress");
    expect(jobColumn({ status: "completed" })).toBe("complete");
    expect(jobColumn({ status: "on_hold" })).toBe("on_hold");
    expect(jobColumn({ status: "estimating" })).toBe("estimating");
    expect(jobColumn({ status: "cancelled" })).toBeNull();
  });
});

describe("moving jobs between stages", () => {
  it("sets status and stage, records it, and moves drips along", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seq = await D.saveSequence(owner, "bulldog", null, { board: "job", stageKey: "materials", name: "Materials" });
    await D.saveStep(owner, "bulldog", seq.id, null, { name: "Hi", method: "email", immediate: false, waitAmount: 1, waitUnit: "days", subject: "Materials", body: "On order" });
    const job = await createRemodelJob(owner, "bulldog", jobInput());
    expect(jobColumn(job)).toBe("accepted");

    const m = await setJobColumn(owner, job.id, "materials");
    expect(m).toMatchObject({ status: "scheduled", jobStage: "materials" });
    expect(await db.dripEnrollment.findFirst({ where: { jobId: job.id } })).toMatchObject({ status: "active", stageKey: "materials" });
    expect(await db.activity.findFirst({ where: { jobId: job.id, type: "job_status" }, orderBy: { createdAt: "desc" } })).toMatchObject({ body: "Moved to Materials Pending" });

    const c = await setJobColumn(owner, job.id, "complete");
    expect(c.status).toBe("completed");
    expect(c.jobStage).toBeNull();
    expect(c.completedAt).not.toBeNull();
    expect(await db.dripEnrollment.findFirst({ where: { jobId: job.id } })).toMatchObject({ status: "stopped" });

    const back = await setJobColumn(owner, job.id, "scheduled");
    expect(back).toMatchObject({ status: "scheduled", jobStage: "scheduled", completedAt: null });
    await expect(setJobColumn(owner, job.id, "estimating")).rejects.toThrow(/stage/);
    await expect(setJobColumn(owner, job.id, "nowhere")).rejects.toThrow(/stage/);
  });

  it("a status change clears the stage; cancelling stops drips", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seq = await D.saveSequence(owner, "bulldog", null, { board: "job", stageKey: "materials", name: "Materials" });
    await D.saveStep(owner, "bulldog", seq.id, null, { name: "Hi", method: "email", immediate: false, waitAmount: 1, waitUnit: "days", subject: "M", body: "M" });
    const job = await createRemodelJob(owner, "bulldog", jobInput());
    await setJobColumn(owner, job.id, "materials");
    const held = await setRemodelStatus(owner, job.id, "on_hold");
    expect(held.jobStage).toBeNull();
    await setJobColumn(owner, job.id, "materials");
    await setRemodelStatus(owner, job.id, "cancelled");
    expect(await db.dripEnrollment.findFirst({ where: { jobId: job.id }, orderBy: { startedAt: "desc" } })).toMatchObject({ status: "stopped", stoppedReason: "Job cancelled" });
  });

  it("a first start date moves an accepted job to Project Scheduled", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seq = await D.saveSequence(owner, "bulldog", null, { board: "job", stageKey: "scheduled", name: "Scheduled" });
    await D.saveStep(owner, "bulldog", seq.id, null, { name: "Hi", method: "email", immediate: false, waitAmount: 1, waitUnit: "days", subject: "S", body: "S" });
    const job = await createRemodelJob(owner, "bulldog", jobInput());
    expect(await db.dripEnrollment.count({ where: { jobId: job.id } })).toBe(0);
    await saveJobEvent(owner, job.id, null, { type: "work", title: "Demo day", startDate: "2031-06-02", endDate: "2031-06-02", startTime: "", endTime: "", crewIds: [], userId: null, notes: "" });
    const after = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(jobColumn(after)).toBe("scheduled");
    expect(await db.dripEnrollment.findFirst({ where: { jobId: job.id } })).toMatchObject({ status: "active", stageKey: "scheduled" });
  });
});

describe("crews and the job team", () => {
  it("owner keeps the crew list; names are unique; Degree has none", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const a = await saveCrew(owner, "bulldog", null, { name: "Framing", color: "dark_blue" });
    await saveCrew(owner, "bulldog", null, { name: "Tile", color: "green" });
    await expect(saveCrew(owner, "bulldog", null, { name: "framing", color: "red" })).rejects.toThrow(/already/);
    await expect(saveCrew(office, "bulldog", null, { name: "X", color: "red" })).rejects.toThrow(/owner/);
    await expect(saveCrew(owner, "degree", null, { name: "X", color: "red" })).rejects.toThrow(/Bulldog/);
    await saveCrew(owner, "bulldog", a.id, { name: "Framing A", color: "purple" });
    expect((await listCrews(office, "bulldog")).map((c) => [c.name, c.color])).toEqual([["Framing A", "purple"], ["Tile", "green"]]);
  });

  it("sets a job's project manager and crew, shows them on the board, and deleting a crew unassigns it", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const degreeOffice = await makeUser("office", "deg@x.test", ["degree"]);
    const crew = await saveCrew(owner, "bulldog", null, { name: "Framing", color: "dark_blue" });
    const job = await createRemodelJob(owner, "bulldog", jobInput());

    await setJobTeam(office, job.id, { projectManagerId: office.id, crewId: crew.id });
    await expect(setJobTeam(office, job.id, { projectManagerId: degreeOffice.id, crewId: "" })).rejects.toThrow(/office/);
    await expect(setJobTeam(degreeOffice, job.id, { projectManagerId: "", crewId: "" })).rejects.toThrow(/not found/i);
    expect(await db.activity.findFirst({ where: { jobId: job.id, type: "job_edited" } })).toMatchObject({ body: "Project manager: office. Crew: Framing" });

    const [card] = await remodelBoard(owner, "bulldog", "2031-05-01");
    expect(card).toMatchObject({ column: "accepted", crew: { name: "Framing", color: "dark_blue" }, projectManager: { id: office.id } });

    await deleteCrew(owner, "bulldog", crew.id);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).crewId).toBeNull();
  });
});

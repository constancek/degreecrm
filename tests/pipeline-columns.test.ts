// Pipeline columns the owner hides on the Degree board, and the board views.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hiddenStages, setHiddenStages } from "@/lib/services/pipeline-columns";
import { BOARD_VIEWS, STAGES } from "@/lib/stages";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

it("the owner hides columns; new requests always show", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const office = await makeUser("office", "f@x.test", ["degree"]);
  await expect(setHiddenStages(office, ["needs_tech"])).rejects.toThrow(/Only the owner/);
  await expect(setHiddenStages(owner, ["new"])).rejects.toThrow(/always show/);
  await expect(setHiddenStages(owner, ["nope"])).rejects.toThrow(/isn't a pipeline column/);
  await setHiddenStages(owner, ["needs_tech", "on_the_way", "needs_tech"]);
  expect(await hiddenStages()).toEqual(["needs_tech", "on_the_way"]);
  expect((await db.company.findFirstOrThrow({ where: { kind: "remodel" } })).hiddenStages).toEqual([]);
  await setHiddenStages(owner, []);
  expect(await hiddenStages()).toEqual([]);
});

it("the request, estimate and job views cover every stage but lost, once", () => {
  const parts = BOARD_VIEWS.flatMap((v) => (v.stages ? [...v.stages] : []));
  expect(new Set(parts).size).toBe(parts.length);
  expect(parts.sort()).toEqual(STAGES.map((s) => s.id).filter((s) => s !== "lost").sort());
});

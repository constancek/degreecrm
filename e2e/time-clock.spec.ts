import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("time clock: a tech clocks in and out on Today; the owner sees the week, corrects it and downloads it", async ({ browser }) => {
  const techCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const tech = await techCtx.newPage();
  await login(tech, "tech1@example.com");
  const bar = tech.getByRole("region", { name: "Time clock" });
  await expect(bar).toBeVisible();
  // A previous run may have left the clock running.
  if (await bar.getByRole("button", { name: "Clock out" }).isVisible()) {
    await bar.getByRole("button", { name: "Clock out" }).click();
    await tech.getByRole("dialog").getByRole("button", { name: "Clock out" }).click();
  }
  await bar.getByRole("button", { name: "Clock in" }).click();
  await expect(bar).toContainText("On the clock");
  await bar.getByRole("button", { name: "Clock out" }).click();
  const d = tech.getByRole("dialog");
  await d.getByLabel("Note (optional)").fill("Extra stop on Elm");
  await d.getByRole("button", { name: "Clock out" }).click();
  await expect(bar).toContainText("Off the clock");

  await tech.getByRole("link", { name: "My hours" }).click();
  await expect(tech.getByRole("heading", { level: 1, name: "Timesheets" })).toBeVisible();
  await expect(tech.getByRole("region", { name: "Entries" })).toContainText("Extra stop on Elm");
  await techCtx.close();

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const owner = await ownerCtx.newPage();
  await login(owner);
  await owner.goto("/timesheets");
  const entries = owner.getByRole("region", { name: "Entries" });
  const row = entries.getByRole("listitem").filter({ hasText: "Extra stop on Elm" }).first();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Edit" }).click();
  const e = owner.getByRole("dialog");
  await e.getByLabel("In").fill("08:00");
  await e.getByLabel("Out").fill("16:30");
  await e.getByRole("button", { name: "Save" }).click();
  await expect(entries.getByRole("listitem").filter({ hasText: "Extra stop on Elm" }).first()).toContainText("8 h 30 min");
  await expect(entries).toContainText("Changed by");

  const csv = await owner.request.get("/timesheets/csv");
  expect(csv.status()).toBe(200);
  expect((await csv.text()).split("\n")[0]).toBe("Person,Date,In,Out,Hours,Note");
  await ownerCtx.close();
});

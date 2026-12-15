import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("job stages: crews in Settings, the job team, DripJobs columns, moving cards and board filters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  const crewName = `Framers ${stamp}`;
  const title = `Porch ${stamp}`;

  // Settings -> Crews: add one.
  await page.goto("/settings?section=crews");
  const crews = page.getByRole("region", { name: "Bulldog Remodel Group crews" });
  await crews.getByRole("button", { name: "Add New Crew" }).click();
  const d = page.getByRole("dialog", { name: "Crew" });
  await d.getByLabel("Crew name").fill(crewName);
  await d.getByLabel("Crew colour").selectOption("teal");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(crews.getByRole("row").filter({ hasText: crewName })).toContainText("Teal");
  if (shots) await page.screenshot({ path: `${shots}/crews.png` });

  // A new scheduled job with no start date lands in Project Accepted with no crew.
  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(title);
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const jobUrl = page.url();

  // Team: project manager + crew.
  const team = page.getByRole("region", { name: "Team" });
  await expect(team).toContainText("No crew assigned");
  await team.getByRole("button", { name: "Edit" }).click();
  const t = page.getByRole("dialog", { name: "Job team" });
  await t.getByLabel("Project manager").selectOption({ index: 1 });
  await t.getByLabel("Crew").selectOption({ label: crewName });
  await t.getByRole("button", { name: "Save" }).click();
  await expect(t).toHaveCount(0);
  await expect(team).toContainText(crewName);

  // The board: DripJobs' five columns, the card shows the crew and a work order link.
  await page.goto("/jobs/board");
  for (const col of ["Project Accepted", "Project Scheduled", "Materials Pending", "Project In Progress", "Project Complete"]) {
    await expect(page.getByRole("region", { name: col, exact: true })).toBeVisible();
  }
  const card = page.getByRole("region", { name: "Project Accepted", exact: true }).getByRole("article", { name: title });
  await expect(card).toContainText(crewName);
  await expect(card.getByRole("link", { name: "Work order" })).toBeVisible();

  // Move it to Materials Pending.
  await page.getByRole("combobox", { name: `Move ${title}` }).selectOption("materials");
  await expect(page.getByRole("region", { name: "Materials Pending", exact: true }).getByRole("article", { name: title })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/jobs-pipeline.png` });

  // Filters: by crew keeps it; "No crew assigned" hides it; Reset brings all back.
  const filters = page.getByRole("form", { name: "Filter jobs" });
  await filters.getByLabel("Crew").selectOption({ label: crewName });
  await filters.getByRole("button", { name: "Go" }).click();
  await expect(page).toHaveURL(/crew=/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article", { name: title })).toBeVisible();
  await filters.getByLabel("Crew").selectOption("none");
  await filters.getByRole("button", { name: "Go" }).click();
  await expect(page.getByRole("article", { name: title })).toHaveCount(0);
  await filters.getByRole("link", { name: "Reset" }).click();
  await expect(page.getByRole("article", { name: title })).toBeVisible();

  // The job page shows the stage and history.
  await page.goto(jobUrl);
  await expect(page.getByRole("combobox", { name: `Move ${title}` })).toHaveValue("materials");
  await page.getByRole("combobox", { name: `Move ${title}` }).selectOption("in_progress");
  await expect(page.getByRole("combobox", { name: `Move ${title}` })).toHaveValue("in_progress");

  // Deleting the crew puts the job back to "No crew assigned".
  await page.goto("/settings?section=crews");
  page.once("dialog", (x) => x.accept());
  await crews.getByRole("row").filter({ hasText: crewName }).getByRole("button", { name: "Delete" }).click();
  await expect(crews.getByRole("row").filter({ hasText: crewName })).toHaveCount(0);
  await page.goto(jobUrl);
  await expect(page.getByRole("region", { name: "Team" })).toContainText("No crew assigned");
  await switchCompany(page, "Degree");
});

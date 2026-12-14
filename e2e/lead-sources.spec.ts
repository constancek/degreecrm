import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("lead sources: the owner adds them in Settings, a new Degree lead records where they heard of us, a rename carries over; Bulldog deals get suggestions", async ({ page }) => {
  await login(page);
  const stamp = Date.now();
  await page.goto("/settings?section=sources");
  const degree = page.getByRole("region", { name: "Degree of Comfort lead sources" });
  await degree.getByRole("button", { name: "Add the usual sources" }).click();
  await expect(degree.getByText("Nextdoor", { exact: true })).toBeVisible();

  await page.goto("/leads/new");
  await page.getByLabel("Name").fill(`Source Person ${stamp}`);
  await page.getByLabel("Phone").fill(`513555${String(stamp).slice(-4)}`);
  await page.getByLabel("Street address").fill("12 Source St");
  await page.getByLabel("What's the job?").fill("AC tune-up");
  await page.getByLabel("Heard about us").selectOption("Nextdoor");
  await page.getByRole("button", { name: "Create lead" }).click();
  await page.waitForURL(/\/leads\/(?!new)[^/]+$/);
  await expect(page.getByLabel("Heard about us")).toHaveValue("Nextdoor");

  await page.goto("/settings?section=sources");
  const row = degree.getByRole("listitem").filter({ hasText: "Nextdoor" });
  await expect(row).toContainText("1 lead");
  await row.getByRole("button", { name: "Rename" }).click();
  const d = page.getByRole("dialog");
  await expect(d).toContainText("also goes on the 1 lead");
  await d.getByLabel("Name").fill("Nextdoor app");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(degree.getByText("Nextdoor app", { exact: true })).toBeVisible();

  const bulldog = page.getByRole("region", { name: "Bulldog Remodel Group lead sources" });
  await bulldog.getByRole("button", { name: "+ New source" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(`Home show ${stamp}`);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(bulldog.getByText(`Home show ${stamp}`)).toBeVisible();

  await switchCompany(page, "Bulldog", "/sales?new=1");
  const nd = page.getByRole("dialog");
  await expect(nd.locator(`datalist#deal-sources option[value="Home show ${stamp}"]`)).toHaveCount(1);
});

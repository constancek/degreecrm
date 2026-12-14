import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("pipeline: request / estimate / job views, and the owner hides a column in Settings", async ({ page }) => {
  await login(page);
  const col = (stage: string) => page.locator(`section[data-stage="${stage}"]`);

  await page.goto("/pipeline");
  await expect(col("new")).toBeVisible();
  await expect(col("review_requested")).toBeVisible();
  const views = page.getByRole("navigation", { name: "Board views" });
  await views.getByRole("link", { name: "Jobs" }).click();
  await expect(page).toHaveURL(/view=jobs/);
  await expect(col("job_scheduled")).toBeVisible();
  await expect(col("new")).toHaveCount(0);
  await views.getByRole("link", { name: "Estimates" }).click();
  await expect(col("estimate_sent")).toBeVisible();
  await expect(col("job_scheduled")).toHaveCount(0);

  const choose = async (check: boolean) => {
    await page.goto("/settings?section=pipeline");
    await page.getByRole("button", { name: "Choose columns" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Review requested").setChecked(check);
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d).toHaveCount(0);
  };
  try {
    await choose(false);
    await expect(page.getByRole("region", { name: "Pipeline columns" })).toContainText("Hidden: Review requested.");
    await page.goto("/pipeline");
    await expect(col("new")).toBeVisible();
    await expect(col("review_requested")).toHaveCount(0);
  } finally {
    await choose(true);
  }
  await page.goto("/pipeline");
  await expect(col("review_requested")).toBeVisible();
});

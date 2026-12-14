import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("the owner sets monthly goals on Home and sees them on Reports; a tech doesn't see them", async ({ page, browser }) => {
  await login(page);
  await page.goto("/home");
  const goals = page.getByRole("region", { name: "Monthly goals" });
  await goals.getByRole("button", { name: /^(Set|Change) goals$/ }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Collected each month ($)").fill("40000");
  await d.getByLabel("Sold each month ($)").fill("");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toBeHidden();
  await expect(goals.getByRole("meter", { name: "Collected toward the goal" })).toHaveAttribute("aria-valuetext", /% of \$40,000/);
  await expect(goals).toContainText("No goal set");

  await page.goto("/reports");
  await expect(page.getByRole("region", { name: "Monthly goals" })).toContainText("Goals are set on Home.");

  await switchCompany(page, "Bulldog", "/home");
  await expect(page.getByRole("region", { name: "Monthly goals" }).getByRole("button", { name: "Set goals" })).toBeVisible();

  const techCtx = await browser.newContext();
  const tech = await techCtx.newPage();
  await login(tech, "tech1@example.com");
  await expect(tech.getByRole("region", { name: "Monthly goals" })).toHaveCount(0);
  await techCtx.close();
});

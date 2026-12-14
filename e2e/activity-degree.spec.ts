import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("Degree Activity: a website request shows under Leads and stages, linked to the lead", async ({ page, request }) => {
  const stamp = Date.now();
  await request.post("/api/intake/web", {
    headers: { origin: "https://cincydegreeofcomfort.com" },
    data: { name: `Feed Person ${stamp}`, phone: `513555${String(stamp).slice(-4)}`, street: "9 Feed St", message: "Water heater leaking" },
  });
  await login(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Activity" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
  await page.getByLabel("What").selectOption("leads");
  await page.waitForURL(/kind=leads/);
  const link = page.getByRole("link", { name: new RegExp(`^Feed Person ${stamp}: `) }).first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/leads\//);
});

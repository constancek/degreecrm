import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("alerts: a website request lights the bell; opening Alerts lists it and clears the bell", async ({ page, request }) => {
  const stamp = Date.now();
  await request.post("/api/intake/web", {
    // Its own client address, so it doesn't use up the shared per-address limit the other web-form tests rely on.
    headers: { origin: "https://cincydegreeofcomfort.com", "x-forwarded-for": "203.0.113.41" },
    data: { name: `Alert Person ${stamp}`, phone: `513555${String(stamp).slice(-4)}`, street: "5 Bell St", message: "Furnace noise" },
  });
  await login(page);
  const bell = page.getByRole("link", { name: /^Alerts, \d+/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByRole("heading", { level: 1, name: "Alerts" })).toBeVisible();
  const item = page.getByRole("list", { name: "Alerts" }).getByRole("link").filter({ hasText: `Alert Person ${stamp}` });
  await expect(item).toContainText("New website request");
  await expect(item).toContainText("New");

  // The bell clears once the list has been seen.
  await expect(page.getByRole("link", { name: "Alerts", exact: true })).toBeVisible({ timeout: 10_000 });
  await page.goto("/home");
  await expect(page.getByRole("link", { name: "Alerts", exact: true })).toBeVisible();
});

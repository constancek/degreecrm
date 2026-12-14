import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("columns of your own: the owner adds one to each board; a Bulldog deal moves in and back out", async ({ page }) => {
  const stamp = Date.now();
  const d = page.getByRole("dialog");
  const degree = `Financing ${stamp}`;
  const bulldog = `Design ${stamp}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  await page.goto("/settings?section=pipeline");
  const degreeBox = page.getByRole("region", { name: "Degree of Comfort columns of your own" });
  const bulldogBox = page.getByRole("region", { name: "Bulldog Remodel Group columns of your own" });
  const remove = async (box: typeof degreeBox, name: string) => {
    await page.goto("/settings?section=pipeline");
    const row = box.getByRole("listitem").filter({ hasText: name });
    if (await row.count()) {
      page.once("dialog", (x) => x.accept());
      await row.getByRole("button", { name: "Remove" }).click();
      await expect(row).toHaveCount(0);
    }
  };
  try {
    await degreeBox.getByRole("button", { name: "+ Add column" }).click();
    await d.getByLabel("Column name").fill(degree);
    await d.getByLabel("Goes after").selectOption({ label: "Estimate sent" });
    await d.getByRole("button", { name: "Save" }).click();
    await expect(degreeBox).toContainText(`${degree}After Estimate sent`);

    await bulldogBox.getByRole("button", { name: "+ Add column" }).click();
    await d.getByLabel("Column name").fill(bulldog);
    await d.getByLabel("Goes after").selectOption({ label: "Warm Leads" });
    await d.getByRole("button", { name: "Save" }).click();
    await expect(bulldogBox).toContainText(`${bulldog}After Warm Leads`);

    await page.goto("/pipeline?view=estimates");
    const sections = page.locator("section[data-stage]");
    const order = await sections.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    expect(order.indexOf(degree)).toBe(order.indexOf("Estimate sent") + 1);

    await switchCompany(page, "Bulldog", "/sales?new=1");
    await d.getByLabel("Deal name").fill(`Kitchen ${stamp}`);
    await d.getByLabel("Customer name").fill(`Robin ${stamp}`);
    await d.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `Kitchen ${stamp}` })).toBeVisible();
    await page.goto("/sales");
    const card = page.getByRole("article").filter({ hasText: `Kitchen ${stamp}` });
    await card.getByRole("combobox", { name: `Move Kitchen ${stamp}` }).selectOption({ label: `Move to ${bulldog}` });
    await expect(page.getByRole("region", { name: bulldog }).getByRole("article").filter({ hasText: `Kitchen ${stamp}` })).toBeVisible();
    await page.getByRole("region", { name: bulldog }).getByRole("combobox", { name: `Move Kitchen ${stamp}` }).selectOption({ label: "Move to Warm Leads" });
    await expect(page.getByRole("region", { name: "Warm Leads" }).getByRole("article").filter({ hasText: `Kitchen ${stamp}` })).toBeVisible();
  } finally {
    await remove(degreeBox, degree);
    await remove(bulldogBox, bulldog);
  }
});

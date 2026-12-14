import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("price book: the owner downloads the CSV, imports a new item after a preview, and previews a price change", async ({ page }) => {
  await login(page);
  await page.goto("/pricebook");
  const tools = page.getByRole("region", { name: "Price book tools" });

  const [download] = await Promise.all([page.waitForEvent("download"), tools.getByRole("link", { name: "Download CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^price-book-\d{4}-\d{2}-\d{2}\.csv$/);

  const name = `E2E filter ${Date.now()}`;
  const file = `Name,Trade,Category,SKU,Unit,Cost,Price,Description,Active\n"${name}",HVAC,material,E2E-${Date.now()},ea,4.00,19.50,Test only,no\nBad row,Roofing,material,,ea,,10,,yes\n`;
  await tools.getByRole("button", { name: "Import CSV" }).click();
  await tools.getByLabel("CSV file").setInputFiles({ name: "prices.csv", mimeType: "text/csv", buffer: Buffer.from(file) });
  const preview = tools.getByLabel("Import preview");
  await expect(preview).toContainText("1 new");
  await expect(preview).toContainText('Row 3: Trade "Roofing"');
  await tools.getByRole("button", { name: "Apply 1 change" }).click();
  await expect(tools.getByRole("status")).toContainText("Added 1, updated 0, skipped 1");

  await page.getByRole("link", { name: "Show inactive" }).click();
  await expect(page.getByText(name)).toBeVisible();

  await page.getByRole("region", { name: "Price book tools" }).getByRole("button", { name: "Change prices" }).click();
  await page.getByLabel("Percent").fill("5");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByLabel("Price change preview")).toContainText(/\d+ items? would change/);
  await expect(page.getByRole("button", { name: /^Change \d+ prices?$/ })).toBeEnabled();
});

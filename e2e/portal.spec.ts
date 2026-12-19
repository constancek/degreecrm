import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("Bulldog customer portal: the office makes a link; the customer sees their proposal and opens it", async ({ page, browser }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Harper ${stamp}`);
  await d.getByLabel("Project name").fill(`Mudroom ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Built-in bench");
  await page.getByRole("dialog").getByLabel("Price ($)").fill("3200");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Harper/ })).toBeVisible();

  // To the customer's page via the job.
  await page.getByRole("link", { name: /^Job BRG-\d+$/ }).click();
  await page.getByRole("link", { name: `Harper ${stamp}` }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: `Harper ${stamp}` })).toBeVisible();
  const card = page.getByRole("region", { name: "Customer portal" });
  await card.getByRole("button", { name: "Make portal link" }).click();
  const linkBox = card.getByLabel("Customer portal link");
  await expect(linkBox).toHaveValue(/\/portal\/[\w-]+$/);
  const link = await linkBox.inputValue();
  expect((await page.request.get(link.replace("go.localhost", "localhost"), { maxRedirects: 0 })).status()).toBe(404);

  // The customer, on a phone.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c).toHaveURL(/\/portal\/[\w-]+\/proposals$/);
  await expect(c.getByRole("heading", { level: 1, name: "My Proposals" })).toBeVisible();
  const proposals = c.getByRole("list", { name: "Proposals" });
  await expect(proposals).toContainText(`Mudroom ${stamp}`);
  await expect(proposals).toContainText("Scheduled");
  if (shots) await c.screenshot({ path: `${shots}/portal.png`, fullPage: true });
  await proposals.getByRole("link", { name: /^View proposal BRG-P-\d+$/ }).click();
  await expect(c).toHaveURL(/\/q\/[\w-]+$/);
  await expect(c.getByText("Built-in bench").first()).toBeVisible();

  // The office turns it off; the link stops working.
  page.once("dialog", (dlg) => dlg.accept());
  await card.getByRole("button", { name: "Turn off link" }).click();
  await expect(card.getByRole("button", { name: "Make portal link" })).toBeVisible();
  await c.goto(link);
  await expect(c.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
  await ctx.close();
});

import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("switch to Bulldog, add a job, fill in a purchase order, see it on the job", async ({ page }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  await expect(page.getByRole("heading", { name: "Jobs", exact: true })).toBeVisible();
  // Degree's screens are gone from the menu.
  await expect(page.getByRole("navigation").getByRole("link", { name: "Pipeline", exact: true })).toHaveCount(0);

  const name = `E2E kitchen ${Date.now()}`;
  await page.getByRole("link", { name: "New job" }).first().click();
  await page.getByLabel("Job name").fill(name);
  await page.getByLabel("Materials budget ($)").fill("abc");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByText("Materials budget isn't a dollar amount")).toBeVisible();
  // The error didn't wipe the form.
  await expect(page.getByLabel("Job name")).toHaveValue(name);
  await page.getByLabel("Materials budget ($)").fill("100");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  // The step row moves the job along and stamps each step.
  const progress = page.getByRole("navigation", { name: "Job progress" });
  const status = await page.locator("h1 + span").first().textContent();
  const next = status === "Estimating" ? "Scheduled" : "In progress";
  await progress.getByRole("button", { name: new RegExp(next) }).click();
  await page.getByRole("dialog", { name: next }).getByRole("button", { name: next }).click();
  await expect(page.locator("h1 + span").first()).toHaveText(next);
  await expect(progress).toContainText(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun), /);
  // The job page: contact panel on the left, stage and pill tabs on the right.
  await expect(page.getByRole("complementary", { name: "Job details" }).getByRole("heading", { name: "Contact information" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Job sections" });
  await expect(tabs.getByRole("link", { name: /^Invoices \/ Payments/ })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: /^Notes/ }).click();
  await expect(page.getByText(`Status changed to ${next}`)).toBeVisible();

  await page.getByRole("button", { name: "New PO" }).click();
  await expect(page.getByRole("heading", { name: /^PO-\d+$/ })).toBeVisible();
  await page.getByLabel("Vendor", { exact: true }).fill("Test Supply");
  await page.getByLabel("Item", { exact: true }).fill("Cabinet box");
  await page.getByLabel("Quantity").fill("2");
  await page.getByLabel("Unit cost").fill("62.505");
  await page.getByRole("button", { name: "Save PO" }).click();
  await expect(page.getByText("the unit cost isn't a dollar amount")).toBeVisible();
  await page.getByLabel("Unit cost").fill("62.50");
  await page.getByLabel("Tax").fill("9.75");
  await expect(page.getByTestId("po-total")).toHaveText("$134.75");
  await page.getByRole("button", { name: "Ordered", exact: true }).click();
  await page.getByRole("button", { name: "Save PO" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("PO status")).toHaveValue("ordered");
  await expect(page.getByLabel("Item", { exact: true })).toHaveValue("Cabinet box");

  await page.getByRole("link", { name: `← ${name}` }).click();
  await expect(page.getByText("$34.75 over the $100 budget")).toBeVisible();
  await tabs.getByRole("link", { name: "Purchase orders (1)" }).click();
  await expect(page.getByText("2 ea · Cabinet box")).toBeVisible();

  await page.getByRole("button", { name: "Edit job" }).click();
  await page.getByRole("dialog").getByLabel("Status").selectOption("on_hold");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await tabs.getByRole("link", { name: /^Notes/ }).click();
  await expect(page.getByText("Status changed to On hold")).toBeVisible();

  // Jobs pipeline: the job sits in On hold; "Move to" puts it in another column.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Jobs pipeline" }).click();
  await expect(page.getByRole("heading", { name: "Jobs pipeline" })).toBeVisible();
  await expect(page.getByRole("region", { name: "On hold" }).getByRole("link", { name }).first()).toBeVisible();
  await page.getByRole("combobox", { name: `Move ${name}` }).selectOption("in_progress");
  await expect(page.getByRole("region", { name: "In progress" }).getByRole("link", { name }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "On hold" }).getByRole("link", { name })).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bulldog-board.png` });

  await page.goto("/purchase-orders?q=cabinet");
  await expect(page.getByRole("link", { name })).toBeVisible();

  // Back to Degree: its own list, none of Bulldog's POs.
  await switchCompany(page, "Degree", "/purchase-orders?show=all");
  await expect(page.getByRole("link", { name })).toHaveCount(0);
});

test("a tech can't open Bulldog screens", async ({ page }) => {
  await login(page, "tech1@example.com");
  for (const path of ["/purchase-orders", "/jobs", "/jobs/new"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/my-day$/);
  }
  await expect(page.getByRole("button", { name: "Bulldog" })).toHaveCount(0);
});

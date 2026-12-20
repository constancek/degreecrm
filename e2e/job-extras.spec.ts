import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;
// A 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("Bulldog job labels, attachments and the crew work order", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // Settings: the owner adds DripJobs' usual labels (once).
  await page.goto("/settings?section=labels");
  const usual = page.getByRole("button", { name: "Add DripJobs' usual labels" });
  if (await usual.isVisible()) await usual.click();
  await expect(page.getByText("Permit Pend.", { exact: true })).toBeVisible();

  // An approved proposal with a crew note makes the job.
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Morgan ${stamp}`);
  await d.getByLabel("Project name").fill(`Basement ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Frame walls");
  await page.getByRole("dialog").getByLabel("Price ($)").fill("8000");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Morgan/ })).toBeVisible();
  await page.getByRole("link", { name: /^Job BRG-\d+$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Basement ${stamp}` })).toBeVisible();
  const jobUrl = page.url().split("?")[0]!;

  // Tag the job.
  const labels = page.getByRole("group", { name: "Labels" });
  await expect(async () => {
    await labels.getByText("+ Add label").click();
    await expect(labels.getByRole("button", { name: "Add label Permit Pend." })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await labels.getByRole("button", { name: "Add label Permit Pend." }).click();
  await expect(labels.getByText("Permit Pend.", { exact: true }).first()).toBeVisible();
  await expect(labels.getByRole("button", { name: "Remove label Permit Pend." })).toBeAttached();

  // The same labels go on deals (and their pipeline cards).
  await page.goto("/sales?new=1");
  const lead = page.getByRole("dialog");
  await lead.getByLabel("Deal name").fill(`Attic ${stamp}`);
  await lead.getByLabel("Customer name").fill(`Drew ${stamp}`);
  await lead.getByLabel("Street").fill("7 Sample Ct");
  await lead.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Attic ${stamp}` })).toBeVisible();
  const dealLabels = page.getByRole("group", { name: "Labels" });
  await expect(async () => {
    await dealLabels.getByText("+ Add label").click();
    await expect(dealLabels.getByRole("button", { name: "Add label Need Access" })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dealLabels.getByRole("button", { name: "Add label Need Access" }).click();
  await expect(dealLabels.getByRole("button", { name: "Remove label Need Access" })).toBeAttached();
  await page.goto("/sales");
  await expect(page.getByRole("article").filter({ hasText: `Attic ${stamp}` }).getByText("Need Access")).toBeVisible();

  // It shows on the jobs pipeline card.
  await page.goto("/jobs/board");
  const card = page.getByRole("article").filter({ hasText: `Basement ${stamp}` });
  await expect(card.getByText("Permit Pend.")).toBeVisible();

  // Attachments: upload a photo and put it on the work order.
  await page.goto(`${jobUrl}?tab=files`);
  const files = page.getByRole("region", { name: "Attachments" });
  await expect(files.getByText("No files yet.")).toBeVisible();
  await expect(async () => {
    await page.getByRole("button", { name: "+ Add photos or PDFs" }).click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("dialog").getByLabel("Files").setInputFiles({ name: "before.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("dialog").getByRole("button", { name: "Upload" }).click();
  await expect(files.getByRole("img", { name: "before.png" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Attachments (1)" })).toBeVisible();
  // Over 10 MB is turned down in the browser, before anything is sent.
  await page.getByRole("button", { name: "+ Add photos or PDFs" }).click();
  await page.getByRole("dialog").getByLabel("Files").setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
  await page.getByRole("dialog").getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("huge.png: files can be up to 10 MB");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("link", { name: "Attachments (1)" })).toBeVisible();
  await files.getByRole("button", { name: "Put on the work order: before.png" }).click();
  await expect(files.getByRole("button", { name: "Take off the work order: before.png" })).toBeVisible();

  // The work order: scope without prices, and the photo.
  await page.getByRole("link", { name: "Work order", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Work order · BRG-/ })).toBeVisible();
  await expect(page.getByText("Frame walls")).toBeVisible();
  await expect(page.getByRole("img", { name: "before.png" })).toBeVisible();
  await expect(page.getByText(/\$8,000/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Print work order" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/work-order.png`, fullPage: true });

  // The crew link: same work order, no prices, no customer name, and it can be turned off.
  await page.getByRole("button", { name: "Make crew link" }).click();
  const linkBox = page.getByLabel("Crew work order link");
  await expect(linkBox).toHaveValue(/\/wo\/[\w-]+$/);
  const crewLink = await linkBox.inputValue();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const crew = await ctx.newPage();
  await crew.goto(crewLink);
  await expect(crew.getByRole("heading", { level: 1, name: /^Work order · BRG-/ })).toBeVisible();
  await expect(crew.getByText("Frame walls")).toBeVisible();
  await expect(crew.getByRole("img", { name: "before.png" })).toBeVisible();
  await expect(crew.getByText(`Morgan ${stamp}`)).toHaveCount(0);
  await expect(crew.getByText(/\$8,000/)).toHaveCount(0);
  if (shots) await crew.screenshot({ path: `${shots}/work-order-crew-link.png`, fullPage: true });
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: "Turn link off" }).click();
  await expect(page.getByRole("button", { name: "Make crew link" })).toBeVisible();
  expect((await crew.goto(crewLink))?.status()).toBe(404);
  await ctx.close();
});

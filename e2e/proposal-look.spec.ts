import { expect, test } from "@playwright/test";
import { ORIGIN, login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;
// 1×1 PNG, made up for the test.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("Bulldog proposal page: owner sets the look, the customer sees it, the office countersigns", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // PDF options.
  await page.goto("/settings?section=pdf");
  await page.getByLabel("Font").selectOption({ label: "Georgia" });
  await page.getByLabel("Logo size").selectOption({ label: "Large" });
  await page.getByRole("button", { name: "Save PDF options" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Font")).toHaveValue("georgia");

  // Proposal page: banner, trust builders, about us, social proof, video first, links, a document.
  await page.goto("/settings?section=proposal-page");
  await page.getByLabel("Top banner picture file").setInputFiles({ name: "banner.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Upload" }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "Picture updated" })).toBeVisible();
  const trust = [
    ["Award", "Licensed", "Licensed and insured in Ohio"],
    ["Star", "Five stars", "Rated by our neighbors"],
    ["Clock", "On time", "We show up when we say"],
  ];
  for (const [i, [icon, title, desc]] of trust.entries()) {
    await page.getByLabel(`Trust builder ${i + 1} icon`).selectOption({ label: icon! });
    await page.getByLabel(`Trust builder ${i + 1} title`).fill(title!);
    await page.getByLabel(`Trust builder ${i + 1} description`).fill(desc!);
  }
  await page.getByLabel("Projects completed").fill("500+");
  await page.getByLabel("Years in business").fill("15");
  await page.getByLabel("Customer rating").fill("4.9");
  await page.getByLabel("Show the About us section").check();
  await page.getByLabel("Heading").fill("Who we are");
  await page.getByLabel("Text", { exact: true }).fill("A family remodeling company.");
  for (let n = 0; n < 7; n++) await page.getByRole("button", { name: "Move Video up" }).click();
  await page.getByRole("button", { name: "Save proposal page" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByLabel("Website").fill("https://bulldog.example");
  await page.getByRole("button", { name: "Save links" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" }).last()).toBeVisible();
  await page.getByLabel("Name (optional)").fill(`Certificate of insurance ${stamp}`);
  await page.getByLabel("Document file").setInputFiles({ name: "coi.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 made-up test file") });
  await page.getByRole("button", { name: "Add document" }).click();
  await expect(page.getByRole("link", { name: `Certificate of insurance ${stamp}` })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/settings-proposal-page.png`, fullPage: true });

  // A proposal with one line, a video and countersigning.
  await page.goto("/quotes");
  await page.getByRole("button", { name: "+ New Proposal" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Robin ${stamp}`);
  await d.getByLabel("Street").fill("3 Sample Ct");
  await d.getByLabel("City").fill("Mason");
  await d.getByLabel("Project name").fill(`Kitchen ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByLabel("Name").fill("Cabinets");
  await d.getByLabel("Price ($)").fill("5000");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Cabinets/ })).toBeVisible();
  await page.getByRole("checkbox", { name: /Countersign approved proposal/ }).check();
  await page.getByLabel(/Video link/).fill("https://youtu.be/dQw4w9WgXcQ");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByRole("button", { name: "Send: open link and copy it" }).click();
  const link = (await page.getByText(/\/q\/[\w-]+$/).textContent())!.replace(/^Link( copied)?: /, "");

  // The customer.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByRole("heading", { level: 1, name: "Proposal" })).toBeVisible();
  await expect(c.getByText(`Kitchen ${stamp}`).first()).toBeVisible();
  await expect(c.getByRole("region", { name: "Why choose us" })).toContainText("Licensed and insured in Ohio");
  await expect(c.getByRole("region", { name: "Who we are" })).toContainText("A family remodeling company.");
  await expect(c.getByRole("region", { name: "Who we are" })).toContainText("500+");
  await expect(c.locator('iframe[title="Proposal video"]')).toHaveAttribute("src", /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  const videoY = (await c.getByRole("heading", { name: "Video" }).boundingBox())!.y;
  const linesY = (await c.getByRole("heading", { name: "Line Items" }).boundingBox())!.y;
  expect(videoY).toBeLessThan(linesY);
  const docLink = c.getByRole("link", { name: new RegExp(`Certificate of insurance ${stamp}`) });
  const docRes = await page.request.get(`${ORIGIN}${new URL((await docLink.getAttribute("href"))!, link).pathname}`, { headers: { host: "go.localhost:3100" } });
  expect((await docRes.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(c.getByRole("navigation", { name: "Your portal" }).getByRole("link", { name: "Visit Website" })).toHaveAttribute("href", "https://bulldog.example");
  if (shots) await c.screenshot({ path: `${shots}/proposal-customer-look.png`, fullPage: true });
  await c.getByRole("button", { name: "Approve" }).last().click();
  const a = c.getByRole("dialog", { name: "Approve proposal" });
  await a.getByRole("button", { name: "Type", exact: true }).click();
  await a.getByLabel(/I accept this proposal/).check();
  await a.getByLabel(/I agree to sign electronically/).check();
  await a.getByRole("button", { name: /^Approve(, sign and pay deposit| and sign)$/ }).click();
  await expect(c.getByText(/Approved and signed by Robin/)).toBeVisible();
  await ctx.close();

  // The office countersigns; the PDF prints.
  await page.reload();
  await expect(page.getByText("Waiting for the office to countersign.")).toBeVisible();
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: "Countersign" }).click();
  await expect(page.getByText(/Countersigned by .* on /)).toBeVisible();
  const pdf = await page.request.get(`${ORIGIN}${new URL(link).pathname}/pdf`, { headers: { host: "go.localhost:3100" } });
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  if (shots) (await import("node:fs")).writeFileSync(`${shots}/proposal-look.pdf`, await pdf.body());
});

import { expect, test, type Page } from "@playwright/test";
import { login, switchCompany } from "./helpers";

// The customer's side of Bulldog (DripJobs-style portal frame): top bar, left menu, document in the middle.
// SHOTS=<dir> saves desktop + phone screenshots of every portal page for side-by-side checks.
const shots = process.env.SHOTS;

async function buildSentProposal(page: Page, stamp: number) {
  await page.goto("/quotes");
  await page.getByRole("button", { name: "+ New Proposal" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Morgan Lake ${stamp}`);
  await d.getByLabel("Street").fill("6172 Winding Way");
  await d.getByLabel("City").fill("Maineville");
  await d.getByLabel("Project name").fill(`Kitchen ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  for (const [name, price] of [["Basic", "18457"], ["Essential", "22695"], ["Deluxe", "24679"]]) {
    await page.getByRole("button", { name: "Add Package" }).click();
    await d.getByLabel("Package name").fill(name!);
    await d.getByLabel("Package price ($)").fill(price!);
    await d.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("article", { name: `Package ${name}` })).toBeVisible();
  }
  // DripJobs' "Mark as Recommended" (one package at a time).
  await page.getByRole("article", { name: "Package Basic" }).getByRole("button", { name: "Mark as Recommended" }).click();
  await page.getByRole("article", { name: "Package Essential" }).getByRole("button", { name: "Mark as Recommended" }).click();
  await expect(page.getByRole("article", { name: "Package Essential" })).toContainText("Recommended");
  await expect(page.getByRole("button", { name: "Remove recommendation" })).toHaveCount(1);
  await page.getByRole("button", { name: "Add Optional" }).click();
  await d.getByLabel("Name").fill("Pantry cabinet upgrade");
  await d.getByLabel("Price ($)").fill("489");
  await d.getByRole("button", { name: "Save" }).click();
  await page.getByLabel("Tax rate (%)").fill("6.75");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByRole("button", { name: "Send: copy the link" }).click();
  return (await page.getByText(/\/q\/[\w-]+$/).textContent())!.replace(/^Link( copied)?: /, "");
}

async function snap(p: Page, name: string) {
  if (!shots) return;
  await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

test("Bulldog customer side: portal frame on the proposal, lists, invoices and settings", async ({ page, browser }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  // A company document to share (Company Documents in the portal menu).
  await page.goto("/settings?section=proposal-page");
  await page.getByLabel("Name (optional)").fill(`Certificate of insurance ${stamp}`);
  await page.getByLabel("Document file").setInputFiles({ name: "coi.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 made-up test file") });
  await page.getByRole("button", { name: "Add document" }).click();
  await expect(page.getByRole("link", { name: `Certificate of insurance ${stamp}` })).toBeVisible();
  const link = await buildSentProposal(page, stamp);

  // The pending proposal, desk and phone: frame, header card, package cards, sticky Approve bar.
  for (const [label, viewport] of [["desk", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
    const ctx = await browser.newContext({ viewport });
    const c = await ctx.newPage();
    await c.goto(link);
    await expect(c.getByRole("heading", { level: 1, name: "Proposal" })).toBeVisible();
    await expect(c.getByRole("article", { name: /^Proposal BRG-P-\d+$/ })).toContainText("Pending");
    await expect(c.getByRole("heading", { name: "Select Your Package" })).toBeVisible();
    await expect(c.getByRole("radiogroup", { name: "Packages" }).getByRole("radio")).toHaveCount(3);
    await expect(c.getByRole("button", { name: "Select Package" })).toHaveCount(2);
    await expect(c.getByRole("radio", { name: /^Essential \(recommended\)/ })).toContainText("Recommended");
    await expect(c.getByText("Only $")).toBeVisible();
    await expect(c.getByRole("combobox", { name: "Language" })).toBeVisible();
    if (label === "desk") {
      const nav = c.getByRole("navigation", { name: "Your portal" });
      await expect(nav.getByRole("link", { name: "My Proposals" })).toHaveAttribute("aria-current", "page");
      await expect(nav.getByRole("link", { name: "My Invoices" })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Email Settings" })).toBeVisible();
    } else {
      expect(await c.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
    // Picking Deluxe and the add-on changes the total.
    await c.getByRole("button", { name: "Select Package" }).last().click();
    await c.getByLabel("Add Pantry cabinet upgrade").check();
    await expect(c.getByText("Included", { exact: true })).toBeVisible();
    // Found by hand: a reload used to drop the picks. They're kept now.
    await c.reload();
    await expect(c.getByLabel("Add Pantry cabinet upgrade")).toBeChecked();
    await expect(c.getByRole("radiogroup", { name: "Packages" }).getByRole("radio").last()).toBeChecked();
    await snap(c, `ours-proposal-${label}`);
    await ctx.close();
  }

  // The office approves it without a signature; the deposit invoice is open (sent) at once.
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Morgan/ })).toBeVisible();
  await page.getByRole("link", { name: /^Job BRG-\d+$/ }).click();
  await page.getByRole("link", { name: /^BRG-INV-\d+/ }).first().click();
  await expect(page.getByRole("button", { name: "Get a link to send" })).toHaveCount(0);
  const invoiceLink = (await page.getByText(/\/i\/[\w-]+$/).textContent())!;

  for (const [label, viewport] of [["desk", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
    const ctx = await browser.newContext({ viewport });
    const c = await ctx.newPage();
    // The approved proposal: Scheduled, the signature block.
    await c.goto(link);
    await expect(c.getByRole("article", { name: /^Proposal BRG-P-\d+$/ })).toContainText("Scheduled");
    await expect(c.getByRole("heading", { name: "Your Package" })).toBeVisible();
    await expect(c.getByText("Selection Closed").first()).toBeVisible();
    await snap(c, `ours-approved-${label}`);
    // The invoice: Payment Requested banner, header card, items.
    await c.goto(invoiceLink);
    await expect(c.getByRole("heading", { level: 1, name: /^Invoice #BRG-INV-\d+$/ })).toBeVisible();
    await expect(c.getByRole("region", { name: "Items" })).toBeVisible();
    await snap(c, `ours-invoice-${label}`);
    // My Proposals / Invoices / Email Settings, from the menu.
    const nav = async () => {
      if (label === "phone") {
        await c.getByRole("button", { name: "Open menu" }).click();
        return c.getByRole("dialog").getByRole("navigation", { name: "Your portal" });
      }
      return c.getByRole("navigation", { name: "Your portal" });
    };
    await (await nav()).getByRole("link", { name: "My Invoices" }).click();
    await expect(c.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
    await expect(c.getByRole("list", { name: "Invoices" }).getByRole("link", { name: /^View invoice BRG-INV-\d+$/ })).toBeVisible();
    await snap(c, `ours-invoices-${label}`);
    await (await nav()).getByRole("link", { name: "My Proposals" }).click();
    await expect(c.getByRole("heading", { level: 1, name: "My Proposals" })).toBeVisible();
    await expect(c.getByRole("list", { name: "Proposals" })).toContainText("6172 Winding Way");
    await snap(c, `ours-proposals-${label}`);
    await (await nav()).getByRole("link", { name: "Company Documents" }).click();
    await expect(c.getByRole("heading", { level: 1, name: "Company Documents" })).toBeVisible();
    const doc = c.getByRole("link", { name: `Certificate of insurance ${stamp}` });
    await expect(doc).toBeVisible();
    const file = await c.request.get(`http://localhost:3100${await doc.getAttribute("href")}`, { headers: { host: "go.localhost:3100" } });
    expect(file.status()).toBe(200);
    await snap(c, `ours-documents-${label}`);
    await (await nav()).getByRole("link", { name: "Email Settings" }).click();
    await expect(c.getByRole("heading", { name: "Do you want to unsubscribe?" })).toBeVisible();
    await snap(c, `ours-settings-${label}`);
    if (label === "desk") {
      await c.getByRole("switch", { name: "Unsubscribe from all emails" }).click();
      await c.getByRole("button", { name: "Save Settings" }).click();
      await expect(c.getByRole("status")).toHaveText("Your settings are saved. Thank you.");
      await c.reload();
      await expect(c.getByRole("switch", { name: "Unsubscribe from all emails" })).toHaveAttribute("aria-checked", "true");
      await expect(c.getByRole("switch", { name: "Unsubscribe from marketing emails" })).toHaveAttribute("aria-checked", "false");
    }
    await ctx.close();
  }
});

test("Bulldog customer rejects a proposal: reason + comment, banner, Rejected pill, the office sees why", async ({ page, browser }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  const link = await buildSentProposal(page, stamp);
  const quoteUrl = page.url();

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await c.getByRole("button", { name: "Reject" }).first().click();
  const r = c.getByRole("dialog", { name: "Reject proposal" });
  await r.getByLabel("Reason").selectOption("Price is too high");
  await r.getByLabel("Comments (optional)").fill("Going with a smaller kitchen");
  if (shots) await c.screenshot({ path: `${shots}/ours-reject-dialog.png` });
  await r.getByRole("button", { name: "Reject Proposal" }).click();
  await expect(r).toBeHidden();
  await expect(c.getByText('You declined this proposal: "Price is too high: Going with a smaller kitchen"')).toBeVisible();
  await expect(c.getByRole("article", { name: /^Proposal BRG-P-\d+$/ })).toContainText("Rejected");
  await expect(c.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
  await ctx.close();

  await page.goto(quoteUrl);
  await expect(page.getByText(/Declined by the customer on .*: Price is too high: Going with a smaller kitchen/)).toBeVisible();
});

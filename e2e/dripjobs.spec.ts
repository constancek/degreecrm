import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

// A made-up DripJobs copy file: one customer, one job with an invoice and a payment.
function file(stamp: number) {
  return JSON.stringify({
    format: "dripjobs-export-1",
    customers: [
      { ref: `dj-contact:e2e-${stamp}`, name: `DJ Sample ${stamp}`, email: null, phone: null, street: "5 Test Ln", unit: null, city: "Mason", state: "OH", zip: "45040", source: "Website", since: "2026-10-01",
        notes: [{ text: `Prefers mornings ${stamp}`, at: "2026-10-02T10:00:00-05:00", category: "Note" }] },
    ],
    jobs: [
      { ref: `dj-job:e2e-${stamp}`, customerRef: `dj-contact:e2e-${stamp}`, title: `DJ bath ${stamp}`, status: "in_progress", stage: "Project In Progress", contractCents: 1_000_000,
        startDate: "2026-11-12", endDate: null, signedOn: "2026-10-05",
        invoices: [{ ref: `dj-invoice:e2e-${stamp}`, number: `${stamp}`, issuedOn: "2026-10-05", dueOn: "2026-10-05", taxCents: 0, totalCents: 1_000_000,
          items: [{ description: "Bathroom remodel", qty: 1, unitCents: 1_000_000 }],
          payments: [{ ref: `dj-payment:e2e-${stamp}`, amountCents: 400_000, paidOn: "2026-10-06", method: "check", reference: "1001" }] }] },
    ],
  });
}

test("owner copies records in from DripJobs: preview, copy, then it shows on the Bulldog side", async ({ page }) => {
  const stamp = Date.now();
  await login(page);
  await page.goto("/settings");
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Copy from DripJobs" }).click();
  const upload = { name: "dripjobs-import.json", mimeType: "application/json", buffer: Buffer.from(file(stamp)) };
  await page.getByLabel("DripJobs copy file (.json)").setInputFiles(upload);
  await expect(page.getByText("1 new customer")).toBeVisible();
  await expect(page.getByText("$4,000.00 received, $6,000.00 still owed")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dripjobs-import.png`, fullPage: true });
  await page.getByRole("button", { name: "Copy it all in" }).click();
  await expect(page.getByText(/^Copied: 1 new customer, 1 note, 1 job, 1 invoice and 1 payment\./)).toBeVisible();

  // Same file again: nothing new.
  await page.getByLabel("DripJobs copy file (.json)").setInputFiles({ ...upload, name: "again.json" });
  await expect(page.getByText("Everything in this file is already here.")).toBeVisible();

  await switchCompany(page, "Bulldog", "/jobs/board");
  const card = page.getByRole("region", { name: "In progress" }).getByRole("article").filter({ hasText: `DJ bath ${stamp}` });
  await expect(card).toContainText("$6,000");
  await card.getByRole("link", { name: `DJ Sample ${stamp}` }).click();
  await expect(page.getByRole("region", { name: "Money" })).toContainText("$6,000.00");
  await page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Activity" }).click();
  await expect(page.getByText(`Prefers mornings ${stamp}`)).toBeVisible();
  await switchCompany(page, "Degree");
});

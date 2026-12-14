import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

// A 1x1 PNG: the phone shrinks it to JPEG before saving, like a real camera photo.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const file = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });

test("on a phone: photos go on a job, uncategorized ones get filed later, and photos taken offline wait for signal", async ({ page, context }) => {
  const stamp = Date.now();
  await login(page);
  await switchCompany(page, "Bulldog", "/jobs/new");
  await page.getByLabel("Job name").fill(`Deck ${stamp}`);
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`Deck ${stamp}`) })).toBeVisible();
  const jobUrl = page.url();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("region", { name: "Photos" }).getByRole("link", { name: "Take photos" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Take photos" })).toBeVisible();
  // Installs on the home screen as its own app.
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/photos.webmanifest");
  await expect(page.getByRole("radio", { name: "Project" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(`Deck ${stamp}`).first()).toBeVisible();

  await page.getByLabel("Photo library").setInputFiles([file("a.png"), file("b.png")]);
  await expect(page.getByText("Uploaded", { exact: true })).toHaveCount(2, { timeout: 15_000 });

  // One with no job yet.
  await page.getByRole("radio", { name: "Uncategorized" }).click();
  await page.getByLabel("Photo library").setInputFiles([file("c.png")]);
  await expect(page.getByText("Uploaded", { exact: true })).toHaveCount(3, { timeout: 15_000 });

  // No signal: it waits on the phone, then goes up when the signal is back.
  await context.setOffline(true);
  await page.getByLabel("Photo library").setInputFiles([file("d.png")]);
  await expect(page.getByText("Waiting", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "1 photo waiting for signal" })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("Uploaded", { exact: true })).toHaveCount(4, { timeout: 30_000 });

  // File the uncategorized ones on the job.
  await page.goto("/photos?category=uncategorized");
  const loose = page.getByRole("link", { name: /^Uncategorized photo/ });
  await expect(loose).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    await page.goto("/photos?category=uncategorized");
    await page.getByRole("link", { name: /^Uncategorized photo/ }).first().click();
    const box = page.getByRole("region", { name: "File this photo" });
    await box.getByRole("radio", { name: "Project" }).click();
    await box.getByLabel("Search project").fill(`Deck ${stamp}`);
    await box.getByRole("button", { name: new RegExp(`Deck ${stamp}`) }).click();
    await box.getByRole("button", { name: "Move photo" }).click();
    await expect(box.getByText("Moved")).toBeVisible();
  }
  await page.goto("/photos?category=uncategorized");
  await expect(page.getByRole("link", { name: /^Uncategorized photo/ })).toHaveCount(0);

  // All four show on the job.
  await page.goto(jobUrl);
  const section = page.getByRole("region", { name: "Photos" });
  await expect(section.getByRole("heading", { name: /Photos 4/ })).toBeVisible();
  await section.getByRole("link", { name: "See all" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`Photos: .*Deck ${stamp}`) })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Project photo/ })).toHaveCount(4);
});

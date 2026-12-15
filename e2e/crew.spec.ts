import { expect, test } from "@playwright/test";
import { login, ORIGIN, switchCompany } from "./helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const shots = process.env.SHOTS;

test("add a crew member, they fill in their paperwork on a phone, the office approves it", async ({ page, browser }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  await expect(page.getByRole("heading", { name: "Jobs", exact: true })).toBeVisible();
  await page.getByRole("list", { name: "Team" }).getByRole("link", { name: "Crew", exact: true }).click();
  await page.getByRole("link", { name: "Add crew member" }).click();

  const last = `Test${Date.now()}`;
  const phone = `513${String(Date.now()).slice(-7)}`.replace(/^513[01]/, "5135");
  await page.getByLabel("First name").fill("Sam");
  await page.getByLabel("Last name").fill(last);
  await page.getByLabel("Mobile number").fill("555");
  await page.getByLabel("Day rate ($)").fill("200");
  await page.getByRole("button", { name: "Add crew member" }).click();
  await expect(page.getByText("Enter a 10-digit mobile number")).toBeVisible();
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Add crew member" }).click();
  await expect(page.getByText("Bulldog has no texting number in Settings yet")).toBeVisible();
  const link = await page.getByLabel("Their private link").inputValue();
  await page.getByRole("link", { name: "Open their page" }).click();
  await expect(page.getByRole("button", { name: "Approve" })).toBeDisabled();

  // The worker's phone: no login, client host only.
  expect((await page.request.get(link.replace("go.localhost", "localhost"), { maxRedirects: 0 })).status()).toBe(404);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const w = await ctx.newPage();
  const noSidewaysScroll = async () => expect(await w.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await w.goto(link);
  await expect(w.getByRole("heading", { name: "About you" })).toBeVisible();
  await noSidewaysScroll();
  if (shots) await w.screenshot({ path: `${shots}/w-about.png` });
  await w.getByRole("button", { name: "Save & continue" }).click();
  await expect(w.getByRole("alert").filter({ hasText: "This can't be blank" })).toBeVisible();
  await w.getByLabel("Home or mailing address").fill("1 Test St");
  await w.getByLabel("City").fill("Cincinnati");
  await w.getByLabel("ZIP").fill("45202");
  await w.getByRole("button", { name: "Save & continue" }).click();

  await expect(w.getByRole("heading", { name: "Form W-9" })).toBeVisible();
  await noSidewaysScroll();
  await w.getByRole("textbox", { name: "Social Security number" }).fill("219-09-9999");
  await w.getByLabel(/I certify the above/).check();
  await w.getByLabel(/^Signature/).fill(`Sam ${last}`);
  if (shots) await w.screenshot({ path: `${shots}/w-w9.png`, fullPage: true });
  await w.getByRole("button", { name: "Sign & continue" }).click();

  await expect(w.getByRole("heading", { name: "Photo ID" })).toBeVisible();
  await w.locator("input[type=file]").first().setInputFiles({ name: "id.png", mimeType: "image/png", buffer: PNG });
  await expect(w.getByText("Uploaded")).toBeVisible();
  await w.getByRole("button", { name: "Continue" }).click();

  await expect(w.getByRole("heading", { name: "Bulldog Remodel Group agreement" })).toBeVisible();
  await noSidewaysScroll();
  await w.getByLabel(/I have read and will follow/).check();
  await w.getByLabel(/^Sign: type your full name/).fill(`Sam ${last}`);
  if (shots) await w.screenshot({ path: `${shots}/w-agreement.png` });
  await w.getByRole("button", { name: "Sign agreement" }).click();

  await expect(w.getByRole("heading", { name: "How do you want to be paid?" })).toBeVisible();
  await w.getByLabel("Zelle phone number or email").fill("sam@example.com");
  await w.getByRole("button", { name: "Save & continue" }).click();
  await w.getByRole("button", { name: "Skip for now" }).click();
  // Coming back later picks up where they left off, and the number isn't in the page.
  await w.reload();
  expect(await w.content()).not.toContain("219099999");
  await expect(w.getByRole("heading", { name: "Check & send" })).toBeVisible();
  if (shots) await w.screenshot({ path: `${shots}/w-review.png` });
  await w.getByRole("button", { name: "Send to the office" }).click();
  await expect(w.getByRole("heading", { name: "Thanks, it's sent!" })).toBeVisible();

  // Office review.
  await page.reload();
  await expect(page.getByText("Ready for review")).toBeVisible();
  await expect(page.getByRole("img", { name: "Photo ID (front)" })).toBeVisible();
  expect(await page.content()).not.toContain("219-09-9999");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByText("219-09-9999")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/office.png`, fullPage: true });
  const id = page.url().split("/").pop();
  const pdf = await page.request.get(`/crew/${id}/w9`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  const signed = await page.getByRole("link", { name: "Signed copy" }).getAttribute("href");
  expect((await page.request.get(signed!)).headers()["content-type"]).toBe("application/pdf");

  await page.getByRole("button", { name: "Add file" }).click();
  await page.getByRole("dialog").getByLabel("Expires").fill("2030-01-01");
  await page.getByRole("dialog").getByLabel("Photo or PDF").setInputFiles({ name: "coi.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("dialog").getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Expires Jan 1, 2030")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
  await w.reload();
  await expect(w.getByRole("heading", { name: "You're all set" })).toBeVisible();

  // Nobody else can open the files.
  const photo = await page.getByRole("img", { name: "Photo ID (front)" }).getAttribute("src");
  expect((await w.request.get(`${ORIGIN}${photo}`)).status()).toBe(401);
  const t = await (await browser.newContext()).newPage();
  await login(t, "tech1@example.com");
  expect((await t.request.get(`${ORIGIN}${photo}`)).status()).toBe(403);
  await t.goto("/crew");
  await expect(t).toHaveURL(/\/my-day$/);
  await ctx.close();
});

test("crew settings: new agreement wording makes a new version", async ({ page }) => {
  await login(page);
  await page.goto("/settings?section=crew");
  const section = page.locator("section", { hasText: "Degree of Comfort: crew paperwork" });
  await section.getByText("Degree of Comfort: crew paperwork").click();
  const box = section.getByRole("textbox", { name: /Contractor agreement/ });
  const before = await box.inputValue();
  await box.fill(`${before}\n\nEdited ${Date.now()}`);
  await section.getByRole("button", { name: "Save" }).click();
  await expect(section.getByRole("status")).toHaveText(/new version/);
});

test("employees: burden in Settings, add one with no paperwork link, deactivate and reactivate", async ({ page }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  await page.goto("/settings?section=costing");
  const row = page.getByRole("listitem").filter({ hasText: "burden on employee wages" }).filter({ hasText: "Bulldog" });
  await row.getByRole("button", { name: "Change" }).click();
  await page.getByRole("dialog").getByLabel(/Burden on employee wages/).fill("12.5");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toContainText("12.5% burden on employee wages");

  await page.goto("/crew/new");
  const last = `Staff${Date.now()}`;
  await page.getByRole("combobox", { name: "Type" }).selectOption("employee");
  await page.getByLabel("First name").fill("Eve");
  await page.getByLabel("Last name").fill(last);
  await page.getByLabel("Mobile number").fill(`513${String(Date.now()).slice(-7)}`.replace(/^513[01]/, "5135"));
  await page.getByLabel("Hourly wage before burden ($)").fill("30");
  await page.getByLabel("Address (optional)").fill("1 Test St");
  await page.getByLabel("City").fill("Cincinnati");
  await expect(page.getByLabel("Text them the link now")).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/employee-new.png`, fullPage: true });
  await page.getByRole("button", { name: "Add crew member" }).click();
  await expect(page.getByLabel("Their private link")).toHaveCount(0);
  await page.getByRole("link", { name: "Open their page" }).click();
  await expect(page.getByRole("heading", { name: new RegExp(last) })).toBeVisible();
  await expect(page.getByText(/paid through payroll/)).toBeVisible();
  await expect(page.getByText("1 Test St, Cincinnati")).toBeVisible();
  await expect(page.getByText("W-9")).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/employee.png`, fullPage: true });
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Deactivate" }).click();
  await page.getByRole("button", { name: "Reactivate" }).click();
  await expect(page.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await switchCompany(page, "Degree");
});

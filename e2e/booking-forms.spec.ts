import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;
// A 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** The next day from tomorrow on that falls on `weekday` (0 = Sunday). */
function nextDay(weekday: number) {
  const d = new Date(Date.now() + 2 * 86_400_000);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

test("booking forms: the owner makes one, a customer requests an appointment on a phone, the office sees the deal; send link and portal menu", async ({ page, browser }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/settings?section=booking");

  // The first form, then its settings and a question.
  await page.getByRole("button", { name: "Add Booking Form" }).click();
  await page.getByRole("dialog").getByLabel("Form name").fill(`Form ${stamp}`);
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: `Form ${stamp}` })).toBeVisible();
  const link = await page.getByLabel("Customer booking link", { exact: true }).getByRole("textbox").inputValue();
  expect(link).toMatch(/\/book\/[a-z0-9-]+$/);
  await expect(page.getByRole("link", { name: "Download QR code" })).toHaveAttribute("href", /^data:image\/png/);
  const form = page.getByRole("form", { name: "Form settings" });
  await form.getByLabel("Lead source").fill("Website");
  await form.getByLabel("Let customers add photos").check();
  await form.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Add Question" }).click();
  const qd = page.getByRole("dialog", { name: "Add Question" });
  await qd.getByLabel("Question").fill("Which room?");
  await qd.getByLabel("Answer type").selectOption("dropdown");
  await qd.getByLabel("Choices, one per line").fill("Kitchen\nBath");
  await qd.getByLabel("Required").check();
  await qd.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem", { name: "Which room?" })).toContainText("Dropdown, required: Kitchen, Bath");
  await expect(page.getByRole("textbox", { name: "Embed code" })).toHaveValue(new RegExp(`${link}\\?embed=1`));
  if (shots) await page.screenshot({ path: `${shots}/booking-edit.png`, fullPage: true });

  // The CRM host doesn't serve it.
  expect((await page.request.get(link.replace("go.localhost", "localhost"))).status()).toBe(404);

  // The customer, on a phone. Any website may frame the form.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  expect((await c.goto(link))!.headers()["content-security-policy"]).toBe("frame-ancestors *");
  await expect(c.getByRole("heading", { level: 1, name: "Appointment Request" })).toBeVisible();
  await c.getByLabel("First Name").fill("Quinn");
  await c.getByLabel("Last Name").fill(`Booker${stamp}`);
  await c.getByLabel("Email Address").fill(`quinn${stamp}@example.com`);
  await c.getByLabel("Phone Number").fill("513-555-0194");
  await c.getByLabel("Address *", { exact: true }).fill("88 Test Ave");
  await c.getByLabel("City").fill("Cincinnati");
  await c.getByLabel("Postal Code").fill("45202");
  await c.getByLabel("Tell us about your project").fill("New kitchen cabinets and counters");
  await c.getByLabel("Preferred Date").fill(nextDay(3));
  await c.getByLabel("Which room?").selectOption("Kitchen");
  await c.getByLabel(/I accept the/).check();
  await c.getByRole("button", { name: "Submit Request" }).click();
  await expect(c.getByRole("alert").filter({ hasText: "time of day" })).toBeVisible();
  await c.getByLabel("Morning").check();
  await c.locator("input[type=file]").setInputFiles({ name: "room.png", mimeType: "image/png", buffer: PNG });
  await expect(c.getByRole("img", { name: "Photo 1" })).toBeVisible();
  expect(await c.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (shots) {
    await c.screenshot({ path: `${shots}/booking-phone.png`, fullPage: true });
    await c.setViewportSize({ width: 1200, height: 900 });
    await c.screenshot({ path: `${shots}/booking-wide.png`, fullPage: true });
    await c.setViewportSize({ width: 390, height: 844 });
  }
  await c.getByRole("button", { name: "Submit Request" }).click();
  await expect(c.getByRole("heading", { name: "Request received" })).toBeVisible();
  await c.goto(`${link}/privacy`);
  await expect(c.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
  await c.goto(`${link}/terms`);
  await expect(c.getByRole("heading", { level: 1, name: "Terms and Conditions" })).toBeVisible();

  // The office: a deal in Estimate Requested with the request on it.
  await page.goto("/sales");
  await page.getByRole("link", { name: `Quinn Booker${stamp}` }).first().click();
  const card = page.getByRole("region", { name: "Appointment request" });
  await expect(card).toContainText("Morning");
  await expect(card).toContainText("Kitchen");
  await expect(card).toContainText("Didn't agree to texts");
  // The customer's photo is on the deal and loads.
  const photo = page.locator('img[src*="/photos/"]').first();
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  if (shots) await page.screenshot({ path: `${shots}/booking-deal.png`, fullPage: true });

  // A proposal for the deal carries the answers on its Booking form tab.
  await page.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("link", { name: "Booking form", exact: true }).click();
  await expect(page.getByRole("region", { name: "Appointment request" })).toContainText("Morning");
  if (shots) await page.screenshot({ path: `${shots}/booking-proposal-tab.png`, fullPage: true });

  // Send booking link: test mode says why it won't go to a customer.
  await page.goto("/appointments");
  await page.getByRole("button", { name: "Send booking link" }).click();
  const sd = page.getByRole("dialog", { name: "Send booking link" });
  await expect(sd.getByLabel("Text", { exact: true }).last()).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/booking-send.png` });
  await sd.getByRole("radio", { name: "Email" }).check();
  await sd.getByLabel("Email address").fill("someone@example.com");
  await sd.getByRole("button", { name: "Send", exact: true }).click();
  await expect(sd.getByRole("alert")).toBeVisible();
  await sd.getByRole("button", { name: "Cancel" }).click();

  // The portal menu leads back to the form.
  await page.goto(`/customers?q=Booker${stamp}`);
  await page.getByRole("link", { name: `Quinn Booker${stamp}` }).first().click();
  const portal = page.getByRole("region", { name: "Customer portal" });
  await portal.getByRole("button", { name: "Make portal link" }).click();
  await c.goto(await portal.getByLabel("Customer portal link").inputValue());
  await c.getByRole("button", { name: "Open menu" }).click();
  const menu = c.getByRole("dialog").getByRole("navigation", { name: "Your portal" });
  if (shots) await c.screenshot({ path: `${shots}/portal-menu.png` });
  await expect(menu.getByRole("link", { name: "My Invoices" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Email Settings" })).toHaveAttribute("href", /\/portal\/[\w-]+\/settings$/);
  await menu.getByRole("link", { name: "Request Appointment" }).click();
  await expect(c).toHaveURL(/\/portal\/[\w-]+\/appointment$/);
  // The form inside the portal starts with what we know about the customer.
  await expect(c.getByRole("heading", { name: "Appointment Request" })).toBeVisible();
  await expect(c.getByLabel("First Name")).toHaveValue("Quinn");
  await ctx.close();
});

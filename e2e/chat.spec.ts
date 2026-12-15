import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ENV } from "../playwright.config";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("chat: a text to Bulldog's number lands in Chat (unread), the office reads and replies from Bulldog's number", async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  const stamp = Date.now();
  const name = `Chet ${stamp}`;

  // Bulldog's texting number + the contact's number as a test number (Bulldog is in test mode).
  await page.goto("/settings?section=crew");
  await page.getByText("Bulldog Remodel Group: crew paperwork").click();
  const fromBox = page.getByLabel("Quo number to text from").last();
  const oldFrom = await fromBox.inputValue();
  await fromBox.fill("513-555-0198");
  await page.getByRole("button", { name: "Save" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" }).last()).toBeVisible();

  await page.goto("/settings?section=email");
  const bulldog = page.getByRole("region", { name: "Bulldog Remodel Group email and texting" });
  const phones = bulldog.getByLabel("Test mobile numbers");
  const oldPhones = await phones.inputValue();
  await phones.fill([oldPhones, "(513) 555-0174"].filter(Boolean).join(", "));
  await bulldog.getByRole("button", { name: "Save" }).click();
  await expect(bulldog.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  await page.goto("/customers");
  await page.getByRole("button", { name: "+ Add Contact" }).click();
  const c = page.getByRole("dialog", { name: "Add customer" });
  await c.getByLabel("Name").fill(name);
  await c.getByLabel("Mobile phone").fill("513-555-0174");
  await c.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  // Chat from the contact page: an empty conversation, ready to text.
  await page.getByRole("link", { name: "Chat", exact: true }).last().click();
  await expect(page.getByRole("region", { name: "Conversation" }).getByText("No texts yet. Write the first one below.")).toBeVisible();

  // Quo webhook: the contact texts Bulldog's number (signed like Quo does).
  const body = JSON.stringify({ object: { type: "message.received", data: { object: { id: `msg_chat_${stamp}`, from: "+15135550174", to: ["+15135550198"], text: "Is Thursday still ok?", direction: "incoming" } } } });
  const ts = String(Date.now());
  const sig = createHmac("sha256", Buffer.from(E2E_ENV.QUO_WEBHOOK_SECRET, "base64")).update(`${ts}.${body}`).digest("base64");
  const ok = await request.post("/api/webhooks/quo", { headers: { "openphone-signature": `hmac;1;${ts};${sig}`, "content-type": "application/json" }, data: body });
  expect(ok.status()).toBe(200);

  // Chat: unread in the menu and the list.
  await page.goto("/home");
  await page.getByRole("link", { name: /^Chat \d+ unread$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Chat" })).toBeVisible();
  await page.getByRole("link", { name: "Unread", exact: true }).click();
  const convo = page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: new RegExp(`${name}.*Is Thursday still ok\\?`) });
  await expect(convo).toContainText("1 new");
  await page.getByRole("link", { name: "All", exact: true }).click();
  await page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: new RegExp(name) }).click();

  const thread = page.getByRole("region", { name: "Conversation" });
  await expect(thread.getByRole("heading", { level: 2, name })).toBeVisible();
  await expect(thread.getByRole("list", { name: "Text messages" })).toContainText("Is Thursday still ok?");
  await thread.getByLabel("Type your message").fill("Yes, Thursday at 9 works.");
  await thread.getByRole("button", { name: "Send" }).click();
  await expect(thread.getByRole("list", { name: "Text messages" })).toContainText("Yes, Thursday at 9 works.");
  await expect(page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: new RegExp(name) })).toContainText("You: Yes, Thursday at 9 works.");
  if (shots) await page.screenshot({ path: `${shots}/chat.png` });

  // Read now: nothing unread.
  await page.getByRole("link", { name: "Unread", exact: true }).click();
  await expect(page.getByText("You've seen everything.")).toBeVisible();

  // Put the settings back for other tests.
  await page.goto("/settings?section=email");
  await page.getByRole("region", { name: "Bulldog Remodel Group email and texting" }).getByLabel("Test mobile numbers").fill(oldPhones);
  await page.getByRole("region", { name: "Bulldog Remodel Group email and texting" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: "Bulldog Remodel Group email and texting" }).getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.goto("/settings?section=crew");
  await page.getByText("Bulldog Remodel Group: crew paperwork").click();
  await page.getByLabel("Quo number to text from").last().fill(oldFrom);
  await page.getByRole("button", { name: "Save" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" }).last()).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const shots = process.env.SHOTS;

test("the owner adds Bulldog office staff, who see only Bulldog, then turns them off", async ({ page, browser }) => {
  const email = `office${Date.now()}@example.com`;
  await login(page);
  await page.goto("/settings?section=team");
  const form = page.getByRole("form", { name: "Add someone" });
  await form.getByLabel("Name").fill("Lee Office");
  await form.getByLabel("Google sign-in email").fill(email);
  await form.getByLabel("Role").selectOption("office");
  await form.getByRole("button", { name: "Add to the team" }).click();
  await expect(form.getByText("Pick at least one company")).toBeVisible();
  await form.getByLabel("Bulldog").check();
  if (shots) await form.screenshot({ path: `${shots}/team.png` });
  await form.getByRole("button", { name: "Add to the team" }).click();
  await expect(page.getByText(`Lee Office can now sign in with Google as ${email}.`)).toBeVisible();

  const ctx = await browser.newContext();
  const o = await ctx.newPage();
  await o.goto("/login");
  await o.getByLabel("Test login (E2E_AUTH)").fill(email);
  await o.getByRole("button", { name: "Sign in without Google" }).click();
  await expect(o.getByRole("heading", { name: "Hi Lee" })).toBeVisible();
  await expect(o.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Pipeline", exact: true })).toHaveCount(0);
  for (const path of ["/pipeline", "/dispatch", "/pricebook", "/leads/new"]) {
    await o.goto(path);
    await expect(o).toHaveURL(/\/jobs$/);
  }
  await o.goto("/settings?section=team");
  await expect(o.getByRole("heading", { name: "Team" })).toHaveCount(0);
  await expect(o.getByRole("navigation", { name: "Settings sections" }).getByRole("link")).toHaveText(["My profile", "Notifications", "Connections"]);
  expect((await o.request.get("/pay/totals?year=2026")).status()).toBe(403);

  const row = page.getByRole("listitem").filter({ hasText: email });
  await row.getByText("Lee Office").click();
  const access = page.getByRole("form", { name: "Access for Lee Office" }).last();
  await access.getByLabel("Can sign in").uncheck();
  await access.getByRole("button", { name: "Save access" }).click();
  await expect(row.getByText("Sign-in is off")).toBeVisible();
  await o.goto("/jobs");
  await expect(o).toHaveURL(/\/login/);
});

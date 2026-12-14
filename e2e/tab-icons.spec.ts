import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("the tab icon and name follow the picked company", async ({ page, request }) => {
  await login(page);
  await page.goto("/home"); // Degree is picked first
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", /\/icons\/degree\.svg/);
  await expect(page).toHaveTitle(/\| Degree of Comfort$/);
  await switchCompany(page, "Bulldog", "/home");
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", /\/icons\/bulldog\.svg/);
  await expect(page).toHaveTitle(/\| Bulldog Remodel Group$/);
  for (const path of ["/icons/bulldog.svg", "/icons/degree-180.png", "/favicon.ico"]) expect((await request.get(path)).status()).toBe(200);
});

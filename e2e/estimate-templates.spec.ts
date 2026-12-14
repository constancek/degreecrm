import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("estimate templates: save an estimate as a template, start another lead's estimate from it", async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const d = page.getByRole("dialog");
  await login(page);

  const newLead = async (name: string, phone: string) => {
    await page.goto("/leads/new");
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Phone").fill(phone);
    await page.getByLabel("Street address").fill(`${phone.slice(-3)} Template St`);
    await page.getByLabel("What's the job?").fill("Furnace replacement");
    await page.getByRole("button", { name: "Create lead" }).click();
    await page.waitForURL(/\/leads\/(?!new)[^/]+$/);
  };

  await newLead(`Tmpl A ${stamp}`, `513555${String(stamp).slice(-4)}`);
  await page.getByRole("link", { name: "New proposal" }).click();
  await page.getByRole("button", { name: "Start blank instead" }).click();
  await page.waitForURL(/\/proposals\//);
  await page.getByLabel("Essential package price").fill("4200");
  await page.getByLabel("Premium package price").fill("5600");
  await page.getByLabel("Supreme package price").fill("7900");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();

  await page.getByRole("button", { name: "Save as template" }).click();
  await d.getByLabel("Template name").fill(`Furnace ${stamp}`);
  await d.getByLabel("Category (optional)").fill("Heating");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toHaveCount(0);

  await page.goto("/estimate-templates");
  await expect(page.getByRole("region", { name: "Heating" })).toContainText(`Furnace ${stamp}`);
  await expect(page.getByRole("region", { name: "Heating" })).toContainText("Essential $4,200");

  await newLead(`Tmpl B ${stamp}`, `937555${String(stamp).slice(-4)}`);
  await page.getByRole("link", { name: "New proposal" }).click();
  const form = page.getByRole("form", { name: "Start from a template" });
  await form.getByLabel("Template").selectOption({ label: `Furnace ${stamp}` });
  await form.getByRole("button", { name: "Use template" }).click();
  await page.waitForURL(/\/proposals\//);
  await expect(page.getByLabel("Premium package price")).toHaveValue(/5,?600/);
});

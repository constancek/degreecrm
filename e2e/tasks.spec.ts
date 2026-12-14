import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;
const easternToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

test("Bulldog tasks: add one from the Tasks page about a job, see it on the job, tick it off", async ({ page }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // A job to hang the task on.
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Avery ${stamp}`);
  await d.getByLabel("Project name").fill(`Deck ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();

  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
  const add = page.getByRole("dialog");
  await expect(async () => {
    await page.getByRole("button", { name: "+ New task" }).click();
    await expect(add).toBeVisible({ timeout: 1000 });
  }).toPass();
  await add.getByLabel("Task").fill(`Order boards ${stamp}`);
  await add.getByLabel("Due").fill(easternToday());
  const about = add.getByLabel("About (optional)");
  const value = await about.locator("option", { hasText: `Deck ${stamp}` }).getAttribute("value");
  await about.selectOption(value!);
  await add.getByRole("button", { name: "Save" }).click();
  const todayList = page.getByRole("region", { name: "Today" });
  await expect(todayList.getByText(`Order boards ${stamp}`)).toBeVisible();
  await expect(todayList.getByRole("link", { name: new RegExp(`Deck ${stamp}`) })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/tasks.png`, fullPage: true });

  // Home shows it under Tasks due.
  await page.goto("/home");
  await expect(page.getByRole("region", { name: "Tasks due" }).getByRole("link", { name: new RegExp(`Order boards ${stamp}`) })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/home-bulldog.png`, fullPage: true });
  await page.goto("/tasks");

  // On the job's Tasks tab; tick it off there.
  await todayList.getByRole("link", { name: new RegExp(`Deck ${stamp}`) }).click();
  await page.getByRole("link", { name: "Tasks (1)" }).click();
  const onJob = page.getByRole("region", { name: "Tasks", exact: true });
  await onJob.getByRole("button", { name: `Mark done: Order boards ${stamp}` }).click();
  await expect(onJob.getByRole("button", { name: `Mark not done: Order boards ${stamp}` })).toBeVisible();
  await expect(page.getByRole("link", { name: "Tasks (0)" })).toBeVisible();

  // It moves to Done.
  await page.goto("/tasks?status=done");
  await expect(page.getByText(`Order boards ${stamp}`)).toBeVisible();

  // The Activity page shows it, and filters to tasks.
  await page.getByRole("link", { name: "Activity", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
  await expect(page.getByText(`Task done: Order boards ${stamp}`)).toBeVisible();
  await page.getByLabel("What").selectOption("tasks");
  await expect(page).toHaveURL(/kind=tasks/);
  await expect(page.getByText(`Task: Order boards ${stamp}`, { exact: false }).first()).toBeVisible();
});

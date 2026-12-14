import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;
const easternToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

test("Bulldog job schedule: a sold job waits under Needs scheduling, gets crew days from its job page, and shows on the month and 3-day views", async ({ page }) => {
  const stamp = Date.now();
  const today = easternToday();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // Approving a proposal makes a Scheduled job with nothing on the schedule yet.
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Riley ${stamp}`);
  await d.getByLabel("Project name").fill(`Bath ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Tile");
  await page.getByRole("dialog").getByLabel("Price ($)").fill("5000");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Riley/ })).toBeVisible();

  // The menu link opens the schedule; the job is waiting.
  await page.getByRole("link", { name: "Job schedule" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Job Schedule" })).toBeVisible();
  const waiting = page.getByRole("complementary", { name: "Needs scheduling" });
  await waiting.getByRole("link", { name: new RegExp(`Bath ${stamp}`) }).click();

  // The job's Schedule tab: add two crew days.
  await expect(page).toHaveURL(/\/jobs\/[^/?]+\?tab=schedule/);
  await expect(page.getByRole("region", { name: "Schedule", exact: true })).toBeVisible();
  const add = page.getByRole("dialog");
  await expect(async () => {
    if (!(await add.isVisible())) await page.getByRole("button", { name: "+ Add to schedule" }).click();
    await add.getByLabel("Title (optional)").fill(`Demo ${stamp}`, { timeout: 1000 });
  }).toPass();
  await add.getByLabel("First day").fill(today);
  await add.getByLabel("Last day").fill(today);
  await add.getByLabel("Start time (blank = all day)").fill("08:00");
  await add.getByRole("button", { name: "Save" }).click();
  const sched = page.getByRole("region", { name: "Schedule", exact: true });
  await expect(sched.getByText(`Demo ${stamp}`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Schedule (1)" })).toBeVisible();

  // Month view shows it today; it no longer needs scheduling.
  await page.goto("/schedule");
  await expect(page.getByRole("link", { name: new RegExp(`Demo ${stamp}`) })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Needs scheduling" }).getByText(`Bath ${stamp}`)).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/schedule-month.png`, fullPage: true });

  // Filter by type: an inspection filter hides crew work.
  await page.getByLabel("Event type").selectOption("inspection");
  await expect(page).toHaveURL(/type=inspection/);
  await expect(page.getByRole("link", { name: new RegExp(`Demo ${stamp}`) })).toHaveCount(0);

  // 3-day view.
  await page.goto(`/schedule?view=3day&date=${today}`);
  await expect(page.getByRole("link", { name: new RegExp(`Demo ${stamp}`) })).toContainText("8am");
  if (shots) await page.screenshot({ path: `${shots}/schedule-3day.png`, fullPage: true });

  // Remove it from the job page.
  await page.getByRole("link", { name: new RegExp(`Demo ${stamp}`) }).click();
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: /^Remove Crew work on/ }).click();
  await expect(page.getByText("Nothing on the schedule yet.")).toBeVisible();

  // A weekly site meeting for three weeks, then the whole repeat comes off at once.
  const until = new Date(`${today}T12:00:00Z`);
  until.setUTCDate(until.getUTCDate() + 14);
  await page.getByRole("button", { name: "+ Add to schedule" }).click();
  await add.getByLabel("What").selectOption("meeting");
  await add.getByLabel("Title (optional)").fill(`Walkthrough ${stamp}`);
  await add.getByLabel("First day").fill(today);
  await add.getByLabel("Last day").fill(today);
  await add.getByRole("combobox", { name: "Repeat", exact: true }).selectOption("weekly");
  await add.getByLabel("Repeat until").fill(until.toISOString().slice(0, 10));
  await add.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "Schedule (3)" })).toBeVisible();
  await expect(sched.getByText("(repeats)")).toHaveCount(3);
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: `Remove Meeting on ${today} and later repeats` }).click();
  await expect(page.getByText("Nothing on the schedule yet.")).toBeVisible();
});

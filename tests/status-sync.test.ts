// The status page's uptime check and the hourly push of active logins' emails.
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { GET } from "@/app/api/health/route";
import { syncStatusRecipients } from "@/lib/services/status-sync";
import { isClientPath } from "@/lib/hosts";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(() => db.$disconnect());

it("health answers ok with the database up, on both hosts", async () => {
  const res = await GET();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(isClientPath("/api/health")).toBe(true);
});

it("sends only active logins' emails, and only when configured", async () => {
  await makeUser("owner", "o@x.test");
  await makeUser("office", "f@x.test", ["bulldog"]);
  const gone = await makeUser("tech", "t@x.test");
  await db.user.update({ where: { id: gone.id }, data: { active: false } });
  const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);

  vi.stubEnv("STATUS_SYNC_URL", "");
  expect(await syncStatusRecipients()).toBe(0);
  expect(fetchMock).not.toHaveBeenCalled();

  vi.stubEnv("STATUS_SYNC_URL", "https://status.test/api/sync-users");
  vi.stubEnv("STATUS_SYNC_SECRET", "s3cret");
  expect(await syncStatusRecipients()).toBe(2);
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://status.test/api/sync-users");
  expect((init.headers as Record<string, string>).authorization).toBe("Bearer s3cret");
  expect(JSON.parse(String(init.body)).emails.sort()).toEqual(["f@x.test", "o@x.test"]);

  fetchMock.mockResolvedValueOnce(new Response("no", { status: 401 }));
  await expect(syncStatusRecipients()).rejects.toThrow(/401/);
});

// Sends the active logins' email addresses to the status page (STATUS_SYNC_URL, Bearer STATUS_SYNC_SECRET) so
// they get outage and maintenance emails. Only email addresses leave; nothing about customers. Off until both are set.
import { db } from "@/lib/db";

export async function syncStatusRecipients(): Promise<number> {
  const url = process.env.STATUS_SYNC_URL;
  const secret = process.env.STATUS_SYNC_SECRET;
  if (!url || !secret) return 0;
  const users = await db.user.findMany({ where: { active: true }, select: { email: true } });
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ emails: users.map((u) => u.email) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Status sync failed: ${res.status}`);
  return users.length;
}

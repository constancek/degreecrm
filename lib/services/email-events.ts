// What became of an email, as Amazon SES reports it: one that bounced for good, or was marked as spam, suppresses that address, so
// automatic messages stop going to it (the contact's "email suppressed" switch turns it back on). The office gets an alert.

import { db } from "@/lib/db";
import { SYSTEM } from "./actor";
import { recordActivity } from "./activity";

type Recipient = { emailAddress?: string };
export type SesEvent = {
  eventType?: string;
  bounce?: { bounceType?: string; bouncedRecipients?: Recipient[] };
  complaint?: { complainedRecipients?: Recipient[] };
};

/** Bare lower-case address from "Name <a@b.c>" or "a@b.c". */
const bare = (v: string) => (/<([^>]+)>/.exec(v)?.[1] ?? v).trim().toLowerCase();

/** Safe to run twice for the same event: an address already suppressed is left alone. */
export async function handleSesEvent(e: SesEvent): Promise<{ suppressed: number }> {
  const spam = e.eventType === "Complaint";
  // "Transient" bounces (mailbox full, out of office) sort themselves out.
  if (!spam && !(e.eventType === "Bounce" && e.bounce?.bounceType === "Permanent")) return { suppressed: 0 };
  const people = (spam ? e.complaint?.complainedRecipients : e.bounce?.bouncedRecipients) ?? [];
  const addresses = [...new Set(people.map((p) => bare(p.emailAddress ?? "")).filter(Boolean))];
  let suppressed = 0;
  for (const address of addresses) {
    const customers = await db.customer.findMany({ where: { email: { equals: address, mode: "insensitive" }, emailSuppressed: false }, select: { id: true } });
    if (!customers.length) continue;
    // The job it was about, so the alert opens there.
    const last = await db.outboundMessage.findFirst({ where: { channel: "email", to: { equals: address, mode: "insensitive" }, jobId: { not: null } }, orderBy: { createdAt: "desc" }, select: { jobId: true } });
    for (const c of customers) {
      const did = await db.$transaction(async (tx) => {
        const n = await tx.customer.updateMany({ where: { id: c.id, emailSuppressed: false }, data: { emailSuppressed: true } });
        if (!n.count) return false;
        const job = last?.jobId ? await tx.job.findFirst({ where: { id: last.jobId, customerId: c.id }, select: { id: true } }) : null;
        await recordActivity(tx, SYSTEM("Amazon SES"), {
          type: "email_bounced",
          customerId: c.id,
          jobId: job?.id,
          body: spam ? `${address} marked our email as spam. Automatic emails to it are off.` : `Email to ${address} bounced: the address doesn't work. Check it with the customer. Automatic emails to it are off.`,
        });
        return true;
      });
      if (did) suppressed++;
    }
  }
  return { suppressed };
}

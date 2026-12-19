import { describe, expect, it } from "vitest";
import { invoicePill, proposalPill } from "@/lib/portal-status";

describe("portal pills", () => {
  it("names proposals the way DripJobs does", () => {
    expect(proposalPill("sent", false).label).toBe("Pending");
    expect(proposalPill("sent", true).label).toBe("Expired");
    expect(proposalPill("rejected", false).label).toBe("Rejected");
    expect(proposalPill("accepted", false, "scheduled").label).toBe("Scheduled");
    expect(proposalPill("accepted", false, "in_progress").label).toBe("In progress");
    expect(proposalPill("accepted", false, "paid").label).toBe("Completed");
    expect(proposalPill("accepted", false, null).label).toBe("Approved");
  });

  it("names invoices, and an offline request only while unpaid", () => {
    expect(invoicePill("partial").label).toBe("Partially paid");
    expect(invoicePill("overdue").label).toBe("Overdue");
    expect(invoicePill("sent").label).toBe("Open");
    expect(invoicePill("sent", true).label).toBe("Offline requested");
    expect(invoicePill("paid", true).label).toBe("Paid");
  });
});

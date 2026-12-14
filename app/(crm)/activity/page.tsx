import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { runsService } from "@/lib/services/actor";
import { companyScope } from "@/lib/company-scope";
import { formatDateTime } from "@/lib/format";
import { activityFeed, feedKinds, feedUsers } from "@/lib/services/activity-feed";
import { FilterSelect } from "../schedule/filters";

export const metadata: Metadata = { title: "Activity" };

const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** What happened on every record of the company, newest first: Bulldog deals and jobs, Degree leads and service jobs. */
export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const { user, current } = await companyScope();
  if (current.kind === "service" && !runsService(user)) redirect("/jobs");
  const KINDS = feedKinds(current.kind);
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const kind = one("kind") in KINDS ? one("kind") : undefined;
  const before = one("before") && !Number.isNaN(Date.parse(one("before"))) ? new Date(one("before")) : undefined;
  const [feed, users] = await Promise.all([activityFeed(user, current.id, { kind, userId: one("user") || undefined, before }), feedUsers(user, current)]);
  const days = new Map<string, typeof feed.rows>();
  for (const a of feed.rows) {
    const k = dayFmt.format(a.createdAt);
    days.set(k, [...(days.get(k) ?? []), a]);
  }
  const older = feed.more ? `/activity?${new URLSearchParams({ ...(kind ? { kind } : {}), ...(one("user") ? { user: one("user") } : {}), before: feed.more.toISOString() })}` : null;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6">
      <h1 className="text-3xl font-semibold tracking-tight">Activity</h1>
      <div className="flex flex-wrap items-center gap-3">
        <FilterSelect name="kind" label="What" options={[{ value: "", label: "Everything" }, ...Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label }))]} />
        <FilterSelect name="user" label="Who" options={[{ value: "", label: "Everyone" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        {before && (
          <Link href="/activity" className="text-sm text-brand underline">
            Back to newest
          </Link>
        )}
      </div>
      {feed.rows.length === 0 ? (
        <p className="card p-6 text-center text-gray-500">Nothing yet.</p>
      ) : (
        [...days].map(([day, list]) => (
          <section key={day} aria-label={day} className="card p-4">
            <h2 className="font-semibold">{day}</h2>
            <ul className="mt-2 divide-y divide-gray-100">
              {list.map((a) => (
                <li key={a.id} className="py-2.5 text-sm">
                  <p className="break-words whitespace-pre-line text-gray-900">{a.body ?? a.type.replaceAll("_", " ")}</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {formatDateTime(a.createdAt)}, {a.user?.name ?? (a.data && (a.data as { source?: string }).source === "dripjobs" ? "From DripJobs" : "System or customer")}
                    {a.deal && (
                      <>
                        {", "}
                        <Link href={`/sales/${a.deal.id}`} className="text-brand hover:underline">
                          Deal: {a.deal.title}
                        </Link>
                      </>
                    )}
                    {a.lead && (
                      <>
                        {", "}
                        <Link href={`/leads/${a.lead.id}`} className="text-brand hover:underline">
                          {a.lead.customer.name}: {a.lead.title}
                        </Link>
                      </>
                    )}
                    {a.job && !a.lead && (
                      <>
                        {", "}
                        <Link href={`/jobs/${a.job.id}`} className="text-brand hover:underline">
                          {[a.job.number, a.job.title].filter(Boolean).join(" ")}
                        </Link>
                      </>
                    )}
                    {a.customer && !a.deal && !a.job && !a.lead && `, ${a.customer.name}`}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {older && (
        <Link href={older} className="btn-secondary">
          Show older
        </Link>
      )}
    </div>
  );
}

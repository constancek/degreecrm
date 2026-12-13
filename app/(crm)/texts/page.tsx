import type { Metadata } from "next";
import Link from "next/link";
import { timeAgo } from "@/lib/format";
import { listConversations } from "@/lib/services/text-inbox";
import { requireServiceOffice } from "@/lib/session";
import { KeepFresh } from "./live";

export const metadata: Metadata = { title: "Texts" };

export default async function TextsPage({ searchParams }: PageProps<"/texts">) {
  const user = await requireServiceOffice();
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const unread = sp.show === "unread";
  const rows = await listConversations(user, { q, unread });
  const tab = (on: boolean) => (on ? "font-semibold" : "text-brand underline");

  return (
    <div className="mx-auto w-full max-w-3xl p-4">
      <KeepFresh />
      <h1 className="text-2xl font-semibold tracking-tight">Texts</h1>
      <p className="text-sm text-gray-600">Texts with Degree customers. To text someone new, open their customer page.</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Show" className="flex gap-4 text-sm">
          <Link href="/texts" aria-current={unread ? undefined : "page"} className={tab(!unread)}>
            All
          </Link>
          <Link href="/texts?show=unread" aria-current={unread ? "page" : undefined} className={tab(unread)}>
            Unread
          </Link>
        </nav>
        <form action="/texts" className="flex gap-2">
          {unread && <input type="hidden" name="show" value="unread" />}
          <input name="q" type="search" defaultValue={q} className="input" aria-label="Search names and texts" placeholder="Search names and texts" />
          <button className="btn-secondary">Search</button>
        </form>
      </div>
      {rows.length === 0 ? (
        <p className="card mt-4 p-6 text-sm text-gray-600">{q ? "No texts match." : unread ? "You've seen everything." : "No texts yet."}</p>
      ) : (
        <ul className="card mt-4 divide-y text-sm">
          {rows.map((c) => (
            <li key={c.customerId}>
              <Link href={`/texts/${c.customerId}`} className="flex items-start gap-3 px-4 py-3 hover:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className={c.unread ? "font-semibold" : "font-medium"}>{c.name}</span>
                  <span className={`block truncate ${c.unread ? "text-gray-900" : "text-gray-600"}`}>
                    {c.direction === "out" && (c.status === "failed" ? "Not delivered: " : "You: ")}
                    {c.body}
                  </span>
                </span>
                <span className="shrink-0 text-right text-gray-600">
                  {timeAgo(c.createdAt)}
                  {c.unread > 0 && <span className="mt-0.5 ml-auto block w-fit rounded-full bg-brand px-2 text-xs font-semibold text-white">{c.unread} new</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

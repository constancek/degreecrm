import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { timeAgo } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { chatConversations, chatThread } from "@/lib/services/chat";
import { markChatReadAction, sendChatAction } from "../chat-actions";
import { KeepFresh } from "../texts/live";
import { ChatThread, MarkChatRead } from "./thread";

export const metadata: Metadata = { title: "Chat" };

const initials = (n: string) =>
  n
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** Bulldog chat (DripJobs "Chat"): conversations on the left, the open one on the right. Office. */
export default async function ChatPage({ searchParams }: PageProps<"/chat">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/texts");
  if (user.role === "tech") redirect("/my-day");
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const unread = sp.show === "unread";
  const open = typeof sp.c === "string" ? sp.c : "";
  const rows = await chatConversations(user, current.id, { q, unread });
  const thread = open ? await chatThread(user, current.id, open).catch(() => null) : null;
  const newestIn = thread?.messages.filter((m) => m.direction === "in").at(-1);
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ q, show: unread ? "unread" : "", ...extra }).filter(([, v]) => v));
    return `/chat${p.size ? `?${p}` : ""}`;
  };
  const tab = (on: boolean) => (on ? "font-semibold text-gray-900" : "text-gray-600 hover:text-gray-900");

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] w-full flex-col px-4 py-4 sm:px-6">
      <KeepFresh />
      {thread && newestIn && <MarkChatRead mark={markChatReadAction.bind(null, current.id, thread.customer.id, newestIn.at)} />}
      <div className="card flex min-h-0 flex-1 p-0">
        <aside aria-label="Conversations" className={`flex min-h-0 w-full flex-col border-r border-gray-200 md:w-80 ${thread ? "hidden md:flex" : "flex"}`}>
          <div className="space-y-2 border-b border-gray-200 p-3">
            <h1 className="text-lg font-semibold text-gray-900">Chat</h1>
            <form action="/chat" className="flex gap-2">
              {unread && <input type="hidden" name="show" value="unread" />}
              <input name="q" type="search" defaultValue={q} className="input min-w-0 flex-1" aria-label="Search names and texts" placeholder="Search names and texts" />
            </form>
            <nav aria-label="Show" className="flex gap-4 text-sm">
              <Link href={qs({ show: "", c: open })} aria-current={unread ? undefined : "page"} className={tab(!unread)}>
                All
              </Link>
              <Link href={qs({ show: "unread", c: open })} aria-current={unread ? "page" : undefined} className={tab(unread)}>
                Unread
              </Link>
            </nav>
          </div>
          {rows.length === 0 ? (
            <p className="p-4 text-sm text-gray-600">{q ? "No texts match." : unread ? "You've seen everything." : "No texts yet. Open a contact and choose Chat to text them."}</p>
          ) : (
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {rows.map((c) => (
                <li key={c.customerId}>
                  <Link href={qs({ c: c.customerId })} aria-current={c.customerId === open ? "page" : undefined} className={`flex items-start gap-3 px-3 py-3 ${c.customerId === open ? "bg-gray-100" : "hover:bg-gray-50"}`}>
                    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center bg-gray-200 text-sm font-medium text-gray-700">
                      {initials(c.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={`truncate ${c.unread ? "font-semibold text-gray-900" : "font-medium text-gray-900"}`}>{c.name}</span>
                        <span className="shrink-0 text-xs text-gray-500">{timeAgo(c.createdAt)}</span>
                      </span>
                      <span className={`block truncate text-sm ${c.unread ? "text-gray-900" : "text-gray-600"}`}>
                        {c.direction === "out" && (c.status === "failed" ? "Not delivered: " : "You: ")}
                        {c.body}
                      </span>
                      {c.unread > 0 && <span className="mt-0.5 inline-block bg-brand px-1.5 text-xs font-semibold text-white">{c.unread} new</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section aria-label="Conversation" className={`min-h-0 flex-1 flex-col ${thread ? "flex" : "hidden md:flex"}`}>
          {thread ? (
            <>
              <header className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-3">
                <Link href={qs({})} className="text-sm text-gray-600 md:hidden">
                  ← Chats
                </Link>
                <span aria-hidden className="flex size-10 items-center justify-center bg-gray-200 text-sm font-medium text-gray-700">
                  {initials(thread.customer.name)}
                </span>
                <div className="min-w-0">
                  <h2 className="text-xl font-semibold text-gray-900">{thread.customer.name}</h2>
                  <p className="flex flex-wrap gap-x-3 text-sm text-gray-600">
                    {thread.customer.phone && <a href={`tel:${thread.customer.phone}`}>{formatPhone(thread.customer.phone)}</a>}
                    <Link href={`/customers/${thread.customer.id}`} className="underline">
                      Contact page
                    </Link>
                  </p>
                </div>
              </header>
              <ChatThread messages={thread.messages} cantText={thread.cantText} send={sendChatAction.bind(null, current.id, thread.customer.id)} />
            </>
          ) : (
            <p className="m-auto p-6 text-sm text-gray-600">{open ? "Contact not found." : "Pick a conversation."}</p>
          )}
        </section>
      </div>
    </div>
  );
}

"use client";

import { useActionState, useEffect, useRef } from "react";

export type ChatMessage = { id: string; direction: "in" | "out"; body: string; at: string; status: string; by: string | null };
type Result = { error?: string; ok?: string } | undefined;

const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

/** The conversation: bubbles (theirs left, ours right), a line between days, and the message box. */
export function ChatThread({ messages, send, cantText }: { messages: ChatMessage[]; send: (prev: Result, fd: FormData) => Promise<Result>; cantText: string | null }) {
  const [state, action, pending] = useActionState(send, undefined);
  const list = useRef<HTMLOListElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const last = messages.at(-1)?.id;
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last]);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);

  const days = messages.map((m) => DAY.format(new Date(m.at)));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ol ref={list} tabIndex={0} aria-label="Text messages" className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
        {messages.length === 0 && <li className="text-sm text-gray-500">No texts yet. Write the first one below.</li>}
        {messages.map((m, i) => {
          const day = days[i]!;
          const sep = i === 0 || day !== days[i - 1];
          return (
            <li key={m.id}>
              {sep && (
                <div className="my-3 flex items-center gap-3 text-xs text-gray-500" role="separator" aria-label={day}>
                  <span className="h-px flex-1 bg-gray-200" />
                  {day}
                  <span className="h-px flex-1 bg-gray-200" />
                </div>
              )}
              <div className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[75%] px-3 py-2 text-sm ${m.direction === "out" ? "bg-blue-50 text-gray-900" : "bg-gray-100 text-gray-900"}`}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {TIME.format(new Date(m.at))}
                    {m.by ? ` · ${m.by}` : ""}
                    {m.status === "failed" ? " · not delivered" : ""}
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="border-t border-gray-200 p-3">
        {cantText ? (
          <p className="text-sm text-gray-600">Can&apos;t text: {cantText}</p>
        ) : (
          <form ref={form} action={action} className="flex items-end gap-2">
            <textarea
              name="body"
              rows={2}
              maxLength={1600}
              required
              aria-label="Type your message"
              placeholder="Type your message"
              className="input min-h-0 flex-1 resize-none"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  form.current?.requestSubmit();
                }
              }}
            />
            <button className="btn-primary" disabled={pending}>
              {pending ? "Sending…" : "Send"}
            </button>
          </form>
        )}
        {state?.error && (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {state.error}
          </p>
        )}
      </div>
    </div>
  );
}

/** Marks the conversation read once it is really on screen. */
export function MarkChatRead({ mark }: { mark: () => Promise<void> }) {
  useEffect(() => {
    const go = () => {
      if (document.visibilityState === "visible") void mark();
    };
    go();
    document.addEventListener("visibilitychange", go, { once: true });
    return () => document.removeEventListener("visibilitychange", go);
  }, [mark]);
  return null;
}

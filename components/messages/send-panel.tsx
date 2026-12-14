import { ActionButton } from "@/components/ui/action-button";
import { cancelMessageAction, sendMessageAction } from "@/app/(crm)/message-actions";
import type { MessageKind } from "@/lib/message-templates";
import type { Actor } from "@/lib/services/actor";
import { composeMessage, messagesFor } from "@/lib/services/outbound";
import { SendDialog, type Composed } from "./send-dialog";

const when = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
const STATUS: Record<string, string> = { scheduled: "Scheduled", sending: "Sending", sent: "Sent", failed: "Not sent", cancelled: "Cancelled" };

async function compose(actor: Actor, kind: MessageKind, id: string, channel: "email" | "sms"): Promise<Composed | null> {
  return composeMessage(actor, kind, id, channel).catch(() => null);
}

/** Email / Text buttons and the log of what went (or will go) out for one record. */
export async function SendPanel({ actor, kind, id, noun, path, canSend = true }: { actor: Actor; kind: MessageKind; id: string; noun: string; path: string; canSend?: boolean }) {
  const [email, sms, log] = await Promise.all([canSend ? compose(actor, kind, id, "email") : null, canSend ? compose(actor, kind, id, "sms") : null, messagesFor(actor, kind, id)]);
  const action = sendMessageAction.bind(null, kind, id, path);
  return (
    <div className="space-y-3">
      {(email || sms) && (
        <div className="flex flex-wrap gap-2">
          {email && <SendDialog channel="email" noun={noun} composed={email} action={action} />}
          {sms && <SendDialog channel="sms" noun={noun} composed={sms} action={action} />}
        </div>
      )}
      {log.length > 0 && (
        <ul aria-label="Messages sent" className="divide-y border text-sm">
          {log.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="font-medium">{m.channel === "email" ? "Email" : "Text"}</span> to {m.to}
                {m.subject ? <span className="text-gray-600"> · {m.subject}</span> : null}
                <span className="block text-xs text-gray-500">
                  {STATUS[m.status] ?? m.status} · {when(m.status === "sent" && m.sentAt ? m.sentAt : m.sendAt)}
                  {m.error ? ` · ${m.error}` : ""}
                </span>
              </span>
              {m.status === "scheduled" && (
                <ActionButton ask="Cancel this scheduled message?" action={cancelMessageAction.bind(null, m.id, path)}>
                  Cancel
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

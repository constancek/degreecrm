// Outbound email. Senders on a domain in SES_DOMAINS go through Amazon SES (./ses.ts); any other sender goes through Resend
// (RESEND_API_KEY). EMAIL_FROM is the sender when a company has none of its own.

import { createSesClient, sesConfig } from "./ses";

export type EmailInput = {
  to: string;
  /// Sender ("Name <address>"); defaults to EMAIL_FROM. Its domain must be verified with the service that sends it.
  from?: string;
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: { filename: string; content: Buffer }[];
};

export interface EmailClient {
  send(input: EmailInput): Promise<{ id: string | null }>;
}

export function createResendClient(apiKey: string, from: string): EmailClient {
  return {
    async send(input) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: input.from || from,
          to: [input.to],
          cc: input.cc?.length ? input.cc : undefined,
          bcc: input.bcc?.length ? input.bcc : undefined,
          subject: input.subject,
          text: input.text,
          html: input.html,
          reply_to: input.replyTo,
          attachments: input.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })),
        }),
      });
      if (!res.ok) throw new Error(`Email send failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
      const data = (await res.json().catch(() => ({}))) as { id?: string };
      return { id: data.id ?? null };
    },
  };
}

export function createMockEmailClient(): EmailClient & { sent: EmailInput[] } {
  const sent: EmailInput[] = ((globalThis as Record<string, unknown>).__mockEmails ??= []) as EmailInput[];
  return {
    sent,
    async send(input) {
      sent.push(input);
      return { id: `mock_email_${sent.length}` };
    },
  };
}

let override: EmailClient | null = null;
export function setEmailClient(c: EmailClient | null) {
  override = c;
}

const sesDomains = () => (process.env.SES_DOMAINS ?? "").split(/[\s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean);

/** Which service sends for this sender ("Name <a@b.c>" or "a@b.c"), or null when none can. */
export function emailServiceFor(from: string): "ses" | "resend" | null {
  const domain = /@([^\s@<>]+)>?\s*$/.exec(from)?.[1]?.toLowerCase() ?? "";
  if (domain && sesConfig() && sesDomains().includes(domain)) return "ses";
  return domain && process.env.RESEND_API_KEY ? "resend" : null;
}

/** Null when email isn't configured. */
export function getEmailClient(): EmailClient | null {
  if (override) return override;
  if (process.env.MOCK_INTEGRATIONS === "1" && process.env.VERCEL_ENV !== "production") return createMockEmailClient();
  const from = process.env.EMAIL_FROM;
  const key = process.env.RESEND_API_KEY;
  const ses = sesConfig();
  if (!from || (!key && !(ses && sesDomains().length))) return null;
  return {
    async send(input) {
      const sender = input.from || from;
      const service = emailServiceFor(sender);
      if (service === "ses") return createSesClient(ses!, from).send(input);
      if (service === "resend") return createResendClient(key!, from).send(input);
      throw new Error(`No email service is set up for ${sender}`);
    },
  };
}

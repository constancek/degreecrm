// Amazon SES (v2 API). Access is a key for the "crm-email" sign-in, which may only send from our domains (SES_ACCESS_KEY_ID /
// SES_SECRET_ACCESS_KEY). SES_ROLE_ARN wins when set: no stored key, Vercel's identity (OIDC) is traded for an hour's access; our
// AWS account can't add Vercel as an identity provider today. infra/aws-email.yaml makes the sign-in, the domains, the
// configuration set and the bounce topic. Bounces and complaints come back to /api/webhooks/ses (services/email-events.ts).

import { createVerify, X509Certificate } from "node:crypto";
import { AwsClient } from "aws4fetch";
import type { EmailClient, EmailInput } from "./email";

export type SesConfig = { roleArn: string; key?: { accessKeyId: string; secretAccessKey: string }; region: string; configSet: string };
type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; expires: number };

const env = (k: string) => (process.env[k] ?? "").trim();

/** Null until a role or a whole key is set. */
export function sesConfig(): SesConfig | null {
  const roleArn = env("SES_ROLE_ARN");
  const accessKeyId = env("SES_ACCESS_KEY_ID");
  const secretAccessKey = env("SES_SECRET_ACCESS_KEY");
  const key = !roleArn && accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined;
  return roleArn || key ? { roleArn, key, region: env("SES_REGION") || "us-east-2", configSet: env("SES_CONFIG_SET") } : null;
}

const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]+)</${name}>`).exec(xml)?.[1] ?? "";
let cached: { role: string; creds: Creds } | null = null;

async function credentials(c: SesConfig, identity: () => Promise<string>): Promise<Creds> {
  if (c.key) return { ...c.key, expires: Infinity };
  if (cached?.role === c.roleArn && cached.creds.expires - Date.now() > 5 * 60_000) return cached.creds;
  const res = await fetch(`https://sts.${c.region}.amazonaws.com/`, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ Action: "AssumeRoleWithWebIdentity", Version: "2011-06-15", RoleArn: c.roleArn, RoleSessionName: "degreecrm", WebIdentityToken: await identity() }),
  });
  const xml = await res.text();
  if (!res.ok) throw new Error(`Amazon sign-in failed: ${res.status} ${tag(xml, "Code")}`);
  const creds = { accessKeyId: tag(xml, "AccessKeyId"), secretAccessKey: tag(xml, "SecretAccessKey"), sessionToken: tag(xml, "SessionToken"), expires: Date.parse(tag(xml, "Expiration")) };
  cached = { role: c.roleArn, creds };
  return creds;
}

const TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", ics: "text/calendar", csv: "text/csv" };
const utf8 = (Data: string) => ({ Data, Charset: "UTF-8" });

/** The SES v2 SendEmail request for one email. */
export function sesRequest(input: EmailInput, from: string, configSet: string) {
  return {
    FromEmailAddress: input.from || from,
    Destination: { ToAddresses: [input.to], ...(input.cc?.length ? { CcAddresses: input.cc } : {}), ...(input.bcc?.length ? { BccAddresses: input.bcc } : {}) },
    ...(input.replyTo ? { ReplyToAddresses: [input.replyTo] } : {}),
    Content: {
      Simple: {
        Subject: utf8(input.subject),
        Body: { Text: utf8(input.text), ...(input.html ? { Html: utf8(input.html) } : {}) },
        ...(input.attachments?.length
          ? {
              Attachments: input.attachments.map((a) => ({
                FileName: a.filename,
                ContentType: TYPES[a.filename.split(".").pop()!.toLowerCase()] ?? "application/octet-stream",
                ContentDisposition: "ATTACHMENT",
                ContentTransferEncoding: "BASE64",
                RawContent: a.content.toString("base64"),
              })),
            }
          : {}),
      },
    },
    ...(configSet ? { ConfigurationSetName: configSet } : {}),
  };
}

async function vercelIdentity() {
  const { getVercelOidcToken } = await import("@vercel/oidc");
  return getVercelOidcToken();
}

export function createSesClient(c: SesConfig, from: string, identity: () => Promise<string> = vercelIdentity): EmailClient {
  return {
    async send(input) {
      const { accessKeyId, secretAccessKey, sessionToken } = await credentials(c, identity);
      // No automatic retries: an email that did go out must not go out twice.
      const aws = new AwsClient({ accessKeyId, secretAccessKey, sessionToken, region: c.region, service: "ses", retries: 0 });
      const res = await aws.fetch(`https://email.${c.region}.amazonaws.com/v2/email/outbound-emails`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sesRequest(input, from, c.configSet)),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`Email send failed (Amazon SES): ${res.status} ${(await res.text()).slice(0, 300)}`);
      const data = (await res.json().catch(() => ({}))) as { MessageId?: string };
      return { id: data.MessageId ?? null };
    },
  };
}

/** Tests only. */
export const forgetSesCredentials = () => void (cached = null);

// ---------- messages from Amazon (SNS) ----------

export type Sns = { Type: string; MessageId: string; TopicArn: string; Message: string; Timestamp: string; Signature: string; SignatureVersion: string; SigningCertURL: string; Subject?: string; SubscribeURL?: string; Token?: string };
const SNS_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com$/;
const certs = new Map<string, string>();

async function certificate(url: string) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !SNS_HOST.test(u.hostname) || !u.pathname.endsWith(".pem")) throw new Error("Not an AWS certificate address");
  let pem = certs.get(url);
  if (!pem) {
    const r = await fetch(u, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!r.ok) throw new Error(`Certificate: ${r.status}`);
    pem = await r.text();
    new X509Certificate(pem); // throws if it isn't one
    certs.set(url, pem);
  }
  return pem;
}

/** Whether AWS signed this. It says nothing about whose topic it is: check TopicArn too. */
export async function verifySns(m: Sns, cert: (url: string) => Promise<string> = certificate) {
  const keys = m.Type === "Notification" ? ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"] : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"];
  const text = keys
    .filter((k) => m[k as keyof Sns] !== undefined)
    .map((k) => `${k}\n${m[k as keyof Sns]}\n`)
    .join("");
  const algo = m.SignatureVersion === "2" ? "RSA-SHA256" : m.SignatureVersion === "1" ? "RSA-SHA1" : "";
  if (!algo || typeof m.Signature !== "string") return false;
  // A copy kept and sent again much later is refused. AWS retries for about an hour.
  if (!(Math.abs(Date.now() - Date.parse(m.Timestamp)) < 24 * 36e5)) return false;
  return createVerify(algo).update(text, "utf8").verify(await cert(m.SigningCertURL), m.Signature, "base64");
}

/** Answers AWS's "do you want these messages?" for a topic with our name; its messages are still only read from SES_EVENTS_TOPIC_ARN. */
export async function confirmSns(m: Sns) {
  const u = new URL(m.SubscribeURL ?? "");
  if (u.protocol !== "https:" || !SNS_HOST.test(u.hostname) || !m.TopicArn.endsWith(":crm-email-events")) return false;
  return (await fetch(u, { signal: AbortSignal.timeout(8000), redirect: "error" })).ok;
}

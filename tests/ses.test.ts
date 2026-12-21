// Amazon SES: which service sends for which domain, the request we make, signed messages from AWS, and bounces.
import { createSign, generateKeyPairSync } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { emailServiceFor, getEmailClient, setEmailClient } from "@/lib/integrations/email";
import { createSesClient, forgetSesCredentials, sesConfig, sesRequest, verifySns, type Sns } from "@/lib/integrations/ses";
import { POST } from "@/app/api/webhooks/ses/route";
import { handleSesEvent } from "@/lib/services/email-events";
import { makeUser, resetDb } from "./helpers";
import { listAlerts } from "@/lib/services/alerts";
import { createQuote } from "@/lib/services/quotes";

beforeEach(async () => {
  await resetDb();
  setEmailClient(null);
  forgetSesCredentials();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(() => db.$disconnect());

const conf = { roleArn: "arn:aws:iam::111122223333:role/crm-email", region: "us-east-1", configSet: "crm" };
const mail = { to: "pat@customer.test", subject: "Invoice", text: "Hi", from: "Bulldog <hello@bulldog.test>" };
const sts = `<R><AccessKeyId>AKID</AccessKeyId><SecretAccessKey>SECRET</SecretAccessKey><SessionToken>SESSION</SessionToken><Expiration>${new Date(Date.now() + 36e5).toISOString()}</Expiration></R>`;

describe("which service sends", () => {
  it("goes by the sender's domain, so domains move one at a time", () => {
    vi.stubEnv("MOCK_INTEGRATIONS", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "Degree <hello@degree.test>");
    vi.stubEnv("SES_ROLE_ARN", "");
    vi.stubEnv("SES_ACCESS_KEY_ID", "");
    vi.stubEnv("SES_DOMAINS", "bulldog.test, other.test");
    expect(getEmailClient()).toBeNull(); // no role yet
    vi.stubEnv("SES_ROLE_ARN", conf.roleArn);
    expect(emailServiceFor("Bulldog <hello@Bulldog.test>")).toBe("ses");
    expect(emailServiceFor("hello@bulldog.test")).toBe("ses");
    expect(emailServiceFor("hello@notbulldog.test")).toBeNull();
    expect(getEmailClient()).not.toBeNull();
    vi.stubEnv("RESEND_API_KEY", "re_test");
    expect(emailServiceFor("Degree <hello@degree.test>")).toBe("resend");
  });
});

describe("sending", () => {
  it("builds the request with copies, reply address and attachments", () => {
    const r = sesRequest({ ...mail, cc: ["c@x.test"], bcc: ["b@x.test"], replyTo: "office@bulldog.test", html: "<p>Hi</p>", attachments: [{ filename: "Invoice 1.pdf", content: Buffer.from("%PDF") }] }, "default@x.test", "crm");
    expect(r).toMatchObject({ FromEmailAddress: mail.from, Destination: { ToAddresses: [mail.to], CcAddresses: ["c@x.test"], BccAddresses: ["b@x.test"] }, ReplyToAddresses: ["office@bulldog.test"], ConfigurationSetName: "crm" });
    expect(r.Content.Simple.Attachments?.[0]).toMatchObject({ FileName: "Invoice 1.pdf", ContentType: "application/pdf", RawContent: Buffer.from("%PDF").toString("base64") });
  });

  it("borrows access once, sends signed, and never sends twice when Amazon answers with an error", async () => {
    const calls: { url: string; auth: string | null }[] = [];
    let status = 200;
    vi.stubGlobal("fetch", async (u: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(u, init);
      calls.push({ url: req.url, auth: req.headers.get("authorization") });
      if (req.url.startsWith("https://sts.")) return new Response(sts);
      return Response.json(status === 200 ? { MessageId: "m1" } : { message: "nope" }, { status });
    });
    const c = createSesClient(conf, "default@x.test", async () => "vercel-token");
    expect(await c.send(mail)).toEqual({ id: "m1" });
    expect(await c.send(mail)).toEqual({ id: "m1" });
    expect(calls.map((x) => new URL(x.url).host)).toEqual(["sts.us-east-1.amazonaws.com", "email.us-east-1.amazonaws.com", "email.us-east-1.amazonaws.com"]);
    expect(calls[1]!.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/us-east-1\/ses\/aws4_request/);
    status = 500;
    await expect(c.send(mail)).rejects.toThrow(/Amazon SES.*500/);
    expect(calls).toHaveLength(4);
  });
});

describe("signing in to Amazon with a key", () => {
  it("needs both halves, and goes straight to sending", async () => {
    vi.stubEnv("SES_ROLE_ARN", "");
    vi.stubEnv("SES_REGION", "");
    vi.stubEnv("SES_CONFIG_SET", "crm");
    vi.stubEnv("SES_ACCESS_KEY_ID", "AKKEY");
    vi.stubEnv("SES_SECRET_ACCESS_KEY", "");
    expect(sesConfig()).toBeNull();
    vi.stubEnv("SES_SECRET_ACCESS_KEY", "secret");
    const calls: Request[] = [];
    vi.stubGlobal("fetch", async (u: RequestInfo | URL, init?: RequestInit) => {
      calls.push(new Request(u, init));
      return Response.json({ MessageId: "m2" });
    });
    expect(await createSesClient(sesConfig()!, "default@x.test").send(mail)).toEqual({ id: "m2" });
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).host).toBe("email.us-east-2.amazonaws.com");
    expect(calls[0]!.headers.get("authorization")).toContain("Credential=AKKEY/");
    expect(calls[0]!.headers.get("x-amz-security-token")).toBeNull();
  });
});

describe("messages from AWS", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const signed = (extra: Partial<Sns> = {}): Sns => {
    const m = { Type: "Notification", MessageId: "1", TopicArn: "arn:aws:sns:us-east-1:111122223333:crm-email-events", Message: "{}", Timestamp: new Date().toISOString(), SignatureVersion: "2", SigningCertURL: "https://sns.us-east-1.amazonaws.com/x.pem", Signature: "", ...extra };
    const text = ["Message", "MessageId", "Timestamp", "TopicArn", "Type"].map((k) => `${k}\n${m[k as keyof typeof m]}\n`).join("");
    return { ...m, Signature: createSign("RSA-SHA256").update(text).sign(privateKey, "base64") };
  };

  it("are checked: changed, old and unsigned ones are refused", async () => {
    const cert = async () => pem;
    expect(await verifySns(signed(), cert)).toBe(true);
    expect(await verifySns({ ...signed(), Message: '{"eventType":"Bounce"}' }, cert)).toBe(false);
    expect(await verifySns(signed({ Timestamp: new Date(Date.now() - 48 * 36e5).toISOString() }), cert)).toBe(false);
    // A certificate from anywhere but AWS is never fetched.
    await expect(verifySns(signed({ SigningCertURL: "https://evil.test/x.pem" }))).rejects.toThrow(/certificate address/);
    expect((await POST(new Request("https://crm.test", { method: "POST", body: JSON.stringify(signed({ SigningCertURL: "https://evil.test/x.pem" })) }))).status).toBe(403);
    expect((await POST(new Request("https://crm.test", { method: "POST", body: "hello" }))).status).toBe(403);
  });
});

describe("bounces", () => {
  it("suppress the address once and tell the office on the job; temporary ones change nothing", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const customer = await db.customer.create({ data: { name: "Pat Sample", email: "Pat@Customer.test" } });
    const { jobId } = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Bath" });
    await db.outboundMessage.create({ data: { companyId: "bulldog", kind: "invoice", recordId: "x", jobId, channel: "email", to: "pat@customer.test", body: "hi", status: "sent" } });
    const off = async () => (await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).emailSuppressed;

    await handleSesEvent({ eventType: "Bounce", bounce: { bounceType: "Transient", bouncedRecipients: [{ emailAddress: "pat@customer.test" }] } });
    await handleSesEvent({ eventType: "Delivery" });
    expect(await off()).toBe(false);

    const bounce = { eventType: "Bounce", bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: "Pat <pat@customer.test>" }] } };
    expect(await handleSesEvent(bounce)).toEqual({ suppressed: 1 });
    expect(await handleSesEvent(bounce)).toEqual({ suppressed: 0 });
    expect(await off()).toBe(true);
    const rows = await db.activity.findMany({ where: { type: "email_bounced" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ customerId: customer.id, jobId });
    expect(JSON.stringify(await listAlerts(owner))).toContain("bounced");
  });
});

import { generateKeyPairSync, sign } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { suiteGrantsCrm, suiteSignInUrl, verifySuiteToken, type SuiteToken } from "@/lib/suite";

// A made-up suite key pair; the real public key comes from SUITE_PUBLIC_KEY.
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const saved = { key: process.env.SUITE_PUBLIC_KEY, url: process.env.SUITE_URL };

function token(p: Partial<SuiteToken>, key = privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({ typ: "session", aud: "crm", sub: 1, email: "Office@Example.com", name: "Office", m: 0, g: { crm: { "": "user" } }, iat: now, exp: now + 3600, ...p }),
  ).toString("base64url");
  return `v1.${body}.${sign(null, Buffer.from(`v1.${body}`), key).toString("base64url")}`;
}

beforeAll(() => {
  process.env.SUITE_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" }).toString();
  process.env.SUITE_URL = "https://officecrewsuite.example";
});
afterAll(() => {
  process.env.SUITE_PUBLIC_KEY = saved.key;
  process.env.SUITE_URL = saved.url;
});

describe("Office Crew Suite sign-in token", () => {
  it("accepts a token the suite signed for the CRM", () => {
    const t = verifySuiteToken(token({}));
    expect(t?.email).toBe("Office@Example.com");
    expect(t && suiteGrantsCrm(t)).toBe(true);
  });

  it("refuses tokens for another app, expired, unsigned or signed by someone else", () => {
    expect(verifySuiteToken(token({ aud: "kathy" }))).toBeNull();
    expect(verifySuiteToken(token({ exp: Math.floor(Date.now() / 1000) - 5 }))).toBeNull();
    expect(verifySuiteToken(token({}, other.privateKey))).toBeNull();
    const [v, body] = token({}).split(".");
    expect(verifySuiteToken(`${v}.${body}.`)).toBeNull();
    expect(verifySuiteToken(undefined)).toBeNull();
  });

  it("needs CRM access in the suite (or the master admin)", () => {
    expect(suiteGrantsCrm(verifySuiteToken(token({ g: { kathy: { "1": "owner" } } }))!)).toBe(false);
    expect(suiteGrantsCrm(verifySuiteToken(token({ g: {}, m: 1 }))!)).toBe(true);
  });

  it("sends people to the suite and back to the page they wanted", () => {
    expect(suiteSignInUrl("https://bulldog.officecrewsuite.com", "/jobs?x=1")).toBe(
      "https://officecrewsuite.example/sso?app=crm&return=https%3A%2F%2Fbulldog.officecrewsuite.com%2Fjobs%3Fx%3D1",
    );
  });
});

import { createPublicKey, verify, type KeyObject } from "node:crypto";

/**
 * Office Crew Suite sign-in (officecrewsuite.com). The suite signs people in once for every app;
 * it hands them here with a one-time code (/suite/callback), which we swap with this app's own key
 * (SUITE_APP_KEY) for a token signed with Ed25519 and made for this app only (`aud` "crm"). That
 * token then starts an ordinary Auth.js session (provider "suite" in lib/auth.ts). Who may open the
 * CRM at all is the suite's grant; what they may do here stays in Settings -> Team (User row).
 */
export const SUITE_APP_ID = "crm";
export const suiteOn = () => !!process.env.SUITE_URL && !!process.env.SUITE_PUBLIC_KEY && !!process.env.SUITE_APP_KEY;
export const suiteUrl = (path: string) => `${(process.env.SUITE_URL ?? "").replace(/\/+$/, "")}${path}`;

export type SuiteToken = {
  typ: "session"; aud?: string; sub: number; email: string; name: string; m: 0 | 1;
  /** app -> scope -> role */
  g: Record<string, Record<string, string>>; iat: number; exp: number;
};

let keyCache: { pem: string; key: KeyObject } | null = null;
function publicKey() {
  const pem = (process.env.SUITE_PUBLIC_KEY ?? "").replace(/\\n/g, "\n");
  if (keyCache?.pem !== pem) keyCache = { pem, key: createPublicKey(pem) };
  return keyCache.key;
}

/** A valid token for this app, or null. */
export function verifySuiteToken(value: unknown): SuiteToken | null {
  const [v, body, sig] = (typeof value === "string" ? value : "").split(".");
  if (v !== "v1" || !body || !sig) return null;
  try {
    if (!verify(null, Buffer.from(`v1.${body}`), publicKey(), Buffer.from(sig, "base64url"))) return null;
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SuiteToken;
    return p.typ === "session" && p.aud === SUITE_APP_ID && p.exp > Date.now() / 1000 && typeof p.email === "string" ? p : null;
  } catch {
    return null;
  }
}

/** The suite's master admin, or someone it gave access to the CRM. */
export const suiteGrantsCrm = (t: SuiteToken) => t.m === 1 || Object.keys(t.g?.[SUITE_APP_ID] ?? {}).length > 0;

/** Sign in at the suite (if needed), then back to /suite/callback, then `ret` (a path here). */
export const suiteSignInUrl = (appBase: string, ret: string) =>
  suiteUrl(`/sso?app=${SUITE_APP_ID}&return=${encodeURIComponent(`${appBase}${ret}`)}`);

export const suiteSignOutUrl = (appBase: string) => suiteUrl(`/logout?return=${encodeURIComponent(`${appBase}/login`)}`);

/** Swaps the one-time code for this app's token. */
export async function swapSuiteCode(code: string): Promise<string | null> {
  try {
    const res = await fetch(suiteUrl("/api/sso-token"), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.SUITE_APP_KEY ?? ""}` },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as { token?: string };
    return res.ok && data.token ? data.token : null;
  } catch {
    return null;
  }
}

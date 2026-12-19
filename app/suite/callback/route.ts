import { NextResponse, type NextRequest } from "next/server";
import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth";
import { appUrl } from "@/lib/env";
import { suiteOn, swapSuiteCode } from "@/lib/suite";

/** Only back to a page of this app. */
function safeReturn(raw: string | null): string {
  const home = new URL(appUrl());
  try {
    const u = new URL(raw ?? "/", home);
    return u.origin === home.origin && !u.pathname.startsWith("/suite/") ? `${u.pathname}${u.search}` : "/";
  } catch {
    return "/";
  }
}

/**
 * Office Crew Suite hands a signed-in person over here with a one-time code (lib/suite.ts). We swap
 * it with this app's key for a token made for the CRM and start the normal sign-in with it.
 */
export async function GET(req: NextRequest) {
  const login = (error: string) => NextResponse.redirect(`${appUrl()}/login?error=${error}`);
  if (!suiteOn()) return login("Configuration");
  const ret = safeReturn(req.nextUrl.searchParams.get("return"));
  const token = await swapSuiteCode(req.nextUrl.searchParams.get("code") ?? "");
  // A used or expired code (back button, slow network): show the sign-in page, which starts again.
  if (!token) return login("SuiteCode");
  try {
    await signIn("suite", { token, redirectTo: ret });
  } catch (e) {
    if (e instanceof AuthError) return login("SuiteDenied");
    throw e; // signIn's redirect
  }
  return NextResponse.redirect(`${appUrl()}${ret}`);
}

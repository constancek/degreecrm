import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { googleEnabled, signIn } from "@/lib/auth";
import { e2eAuthEnabled } from "@/lib/env";
import { getCurrentUser } from "@/lib/session";
import { appUrl } from "@/lib/env";
import { suiteOn, suiteSignInUrl, suiteSignOutUrl } from "@/lib/suite";

export const metadata: Metadata = { title: "Sign in" };

/** Only allow same-site relative redirects. */
function safeCallback(raw: string | string[] | undefined): string {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v && v.startsWith("/") && !v.startsWith("//") ? v : "/";
}

const ERRORS: Record<string, string> = {
  AccessDenied: "That Google account isn't on the staff list. Ask the owner to add you.",
  CredentialsSignin: "That account isn't on the staff list.",
  Configuration: "Sign-in isn't configured correctly. Check the AUTH_* environment variables.",
  SuiteCode: "Sign-in didn't finish. Please try again.",
  SuiteDenied: "Your Office Crew Suite account doesn't have the CRM, or isn't on the staff list. Ask the owner.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const callbackUrl = safeCallback(params.callbackUrl);
  if (await getCurrentUser()) redirect(callbackUrl);

  const errorKey = typeof params.error === "string" ? params.error : undefined;
  const error = errorKey ? (ERRORS[errorKey] ?? "Sign-in failed. Please try again.") : undefined;
  const suite = suiteOn();
  const suiteHref = suite ? suiteSignInUrl(appUrl(), callbackUrl) : "";
  // Office Crew Suite signs everyone in: go straight there unless something just went wrong.
  if (suite && !error) redirect(suiteHref);

  async function google() {
    "use server";
    await signIn("google", { redirectTo: callbackUrl });
  }

  async function testLogin(formData: FormData) {
    "use server";
    try {
      await signIn("e2e", { email: formData.get("email"), redirectTo: callbackUrl });
    } catch (e) {
      if (e instanceof AuthError) redirect(`/login?error=${e.type}&callbackUrl=${encodeURIComponent(callbackUrl)}`);
      throw e;
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="card w-full max-w-sm p-8">
        <h1 className="text-xl font-semibold text-brand">Degree of Comfort</h1>
        <p className="mt-1 text-sm text-gray-500">Staff sign-in</p>

        {error && <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {suite ? (
          <>
            <a href={suiteHref} className="btn-primary mt-6 w-full">
              Sign in with Office Crew Suite
            </a>
            {errorKey === "SuiteDenied" && (
              <a href={suiteSignOutUrl(appUrl())} className="btn-secondary mt-3 w-full">
                Sign in as someone else
              </a>
            )}
          </>
        ) : googleEnabled ? (
          <form action={google} className="mt-6">
            <button className="btn-primary w-full" type="submit">
              Sign in with Google
            </button>
          </form>
        ) : (
          <p className="mt-6 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            Google sign-in isn&apos;t configured yet (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET).
          </p>
        )}

        {e2eAuthEnabled() && (
          <form action={testLogin} className="mt-6 border-t pt-6">
            <label className="label" htmlFor="email">
              Test login (E2E_AUTH)
            </label>
            <input id="email" name="email" type="email" className="input" required />
            <button className="btn-secondary mt-3 w-full" type="submit">
              Sign in without Google
            </button>
          </form>
        )}
        <p className="mt-6 text-center text-xs text-gray-500">
          <a href="/privacy" className="underline">
            Privacy Policy
          </a>
          {", "}
          <a href="/terms-of-service" className="underline">
            Terms of Service
          </a>
        </p>
      </div>
    </main>
  );
}

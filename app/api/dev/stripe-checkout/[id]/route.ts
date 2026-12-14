import { mockIntegrations } from "@/lib/env";
import { createMockStripeClient } from "@/lib/integrations/stripe";
import { formatCents } from "@/lib/money";

// Stands in for Stripe's checkout page when MOCK_INTEGRATIONS=1 (tests). 404 otherwise.
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function GET(_req: Request, { params }: RouteContext<"/api/dev/stripe-checkout/[id]">) {
  if (!mockIntegrations()) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const s = createMockStripeClient().sessions.get(id);
  if (!s) return new Response("Not found", { status: 404 });
  const html = `<!doctype html><html><head><title>Test checkout</title></head><body style="font-family:sans-serif;max-width:480px;margin:40px auto">
<h1>Test checkout</h1><p>${esc(s.input.description)}</p><p>Paying <strong>${formatCents(s.amountTotal, { cents: true })}</strong> by ${s.input.method === "card" ? "card" : "bank account"}${s.input.feeCents ? ` (includes ${formatCents(s.input.feeCents, { cents: true })} fee)` : ""}.</p>
<form method="post"><button name="outcome" value="paid">Pay (test)</button> ${s.input.method === "ach" ? '<button name="outcome" value="processing">Bank payment started (test)</button>' : ""} <button name="outcome" value="cancel">Back</button></form></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

export async function POST(req: Request, { params }: RouteContext<"/api/dev/stripe-checkout/[id]">) {
  if (!mockIntegrations()) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const mock = createMockStripeClient();
  const s = mock.sessions.get(id);
  if (!s) return new Response("Not found", { status: 404 });
  const outcome = String((await req.formData()).get("outcome") ?? "");
  if (outcome === "cancel") return Response.redirect(s.input.cancelUrl, 303);
  mock.complete(id, outcome === "processing" ? "processing" : "paid");
  return Response.redirect(s.input.successUrl.replace("{CHECKOUT_SESSION_ID}", id), 303);
}

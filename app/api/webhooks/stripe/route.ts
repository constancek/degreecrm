import { verifyStripeWebhook } from "@/lib/integrations/stripe";
import { handleStripeEvent } from "@/lib/services/online-payments";

// Stripe -> checkout.session.completed / async_payment_succeeded / async_payment_failed / expired.
// Signed with STRIPE_WEBHOOK_SECRET; anything unsigned or stale is refused.
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  if (!secret) return new Response("Not configured", { status: 404 });
  const body = await req.text();
  const event = verifyStripeWebhook(body, req.headers.get("stripe-signature"), secret);
  if (!event) return new Response("Bad signature", { status: 400 });
  try {
    await handleStripeEvent(event);
  } catch (e) {
    console.error("[stripe webhook]", e);
    return new Response("Try again", { status: 500 });
  }
  return Response.json({ received: true });
}

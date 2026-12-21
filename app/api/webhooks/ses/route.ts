import { confirmSns, verifySns, type Sns } from "@/lib/integrations/ses";
import { handleSesEvent } from "@/lib/services/email-events";

// Amazon SES → SNS topic "crm-email-events" (infra/aws-email.yaml): bounces and spam complaints. Anything but a 2xx makes AWS try again.
export async function POST(req: Request) {
  let m: Sns;
  try {
    m = JSON.parse(await req.text());
    if (!(await verifySns(m))) throw new Error("signature");
  } catch {
    return new Response("Bad message", { status: 403 });
  }
  if (m.Type === "SubscriptionConfirmation") {
    const ok = await confirmSns(m).catch(() => false);
    return ok ? new Response("Confirmed") : new Response("Unknown topic", { status: 403 });
  }
  const topic = process.env.SES_EVENTS_TOPIC_ARN?.trim();
  if (!topic || m.TopicArn !== topic) return new Response("Unknown topic", { status: 403 });
  if (m.Type !== "Notification") return Response.json({ ok: true });
  let event: unknown;
  try {
    event = JSON.parse(m.Message);
  } catch {
    return Response.json({ ok: true }); // SES's plain-text "topic connected" note
  }
  await handleSesEvent(event as Parameters<typeof handleSesEvent>[0]);
  return Response.json({ ok: true });
}

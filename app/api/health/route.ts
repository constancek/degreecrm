// Uptime check for the status page (status.<domain>, a separate Cloudflare Worker). Public; says only ok / not ok.
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "cache-control": "no-store" };
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true }, { headers });
  } catch (err) {
    console.error("[health]", err);
    return Response.json({ ok: false }, { status: 503, headers });
  }
}

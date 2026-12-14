import { brandImageFile } from "@/lib/services/company-look";

// A company's proposal-page pictures (Settings -> Proposal page): ?company=<id>&kind=hero|about&v=<version>.
// Served on both hosts; they are shown on every sent proposal, so nothing private. Versioned URLs cache forever.
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  const id = u.get("company");
  const kind = u.get("kind");
  if (!id || (kind !== "hero" && kind !== "about")) return new Response("Not found", { status: 404 });
  const f = await brandImageFile(id, kind);
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.body), { headers: { "content-type": f.contentType, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}

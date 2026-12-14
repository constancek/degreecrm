import { staffRoute } from "@/lib/server/office-route";
import { photoImage } from "@/lib/services/photos";

/** ?size=thumb for the ~400px copy. A photo's files never change, so the browser may keep them (never shared caches). */
export async function GET(req: Request, { params }: RouteContext<"/photos/[id]/image">) {
  return staffRoute(async (user) => {
    const { id } = await params;
    const size = new URL(req.url).searchParams.get("size") === "thumb" ? "thumb" : "full";
    const r = await photoImage(user, id, size);
    if (!r) return new Response("Not found", { status: 404 });
    return new Response(Buffer.from(r.blob.body), {
      headers: {
        "content-type": size === "thumb" ? r.blob.contentType : r.photo.contentType,
        "content-disposition": `inline; filename="photo-${id}.jpg"`,
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
      },
    });
  });
}

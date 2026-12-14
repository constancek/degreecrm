import { staffRoute } from "@/lib/server/office-route";
import { addPhoto, PHOTO_CATEGORIES, type PhotoCategory } from "@/lib/services/photos";

/**
 * One photo from the phone's upload queue (multipart: photo, thumb, clientId, category, companyId, leadId|dealId|jobId,
 * takenAt). The custom header makes a cross-site form post impossible without a CORS preflight, which we never allow.
 */
export async function POST(req: Request) {
  if (req.headers.get("x-photo-upload") !== "1") return Response.json({ error: "Bad request" }, { status: 400 });
  return staffRoute(async (user) => {
    const form = await req.formData();
    const str = (k: string) => {
      const v = form.get(k);
      return typeof v === "string" && v ? v : null;
    };
    const photo = form.get("photo");
    const thumb = form.get("thumb");
    if (!(photo instanceof File) || !(thumb instanceof File)) return Response.json({ error: "Pick a photo" }, { status: 400 });
    const category = str("category");
    if (!PHOTO_CATEGORIES.includes(category as PhotoCategory)) return Response.json({ error: "Pick a category" }, { status: 400 });
    const saved = await addPhoto(user, {
      clientId: str("clientId") ?? "",
      category: category as PhotoCategory,
      companyId: str("companyId") ?? "",
      leadId: str("leadId"),
      dealId: str("dealId"),
      jobId: str("jobId"),
      takenAt: new Date(Number(str("takenAt")) || Date.now()),
      note: str("note") ?? "",
      photo: { type: photo.type, bytes: Buffer.from(await photo.arrayBuffer()) },
      thumb: { type: thumb.type, bytes: Buffer.from(await thumb.arrayBuffer()) },
    });
    return Response.json({ id: saved.id });
  });
}

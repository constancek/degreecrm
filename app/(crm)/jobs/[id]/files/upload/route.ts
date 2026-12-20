import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { officeRoute } from "@/lib/server/office-route";
import { startDirectJobUpload } from "@/lib/services/job-extras";

/**
 * Hands the browser a short-lived permission to put one file under this job's folder in the private Blob store (files up to
 * 10 MB can't pass through the app on Vercel). Nothing is listed on the job until finishDirectJobUpload checks what arrived.
 */
export async function POST(req: Request, ctx: RouteContext<"/jobs/[id]/files/upload">) {
  const { id } = await ctx.params;
  return officeRoute(async (user) => {
    const body = (await req.json()) as HandleUploadBody;
    const out = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const allowed = await startDirectJobUpload(user, id, pathname);
        return { ...allowed, addRandomSuffix: false, allowOverwrite: false };
      },
    });
    return Response.json(out);
  });
}

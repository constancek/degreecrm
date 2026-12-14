import "server-only";
import { getCurrentUser, type StaffActor } from "@/lib/session";
import { jsonError } from "./json-error";

/** Route handlers for office staff: 401 when signed out, 403 for techs, our own messages for everything else. */
export async function officeRoute(fn: (user: StaffActor) => Promise<Response>): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  if (user.role === "tech") return Response.json({ error: "Office only" }, { status: 403 });
  try {
    return await fn(user);
  } catch (e) {
    return jsonError(e);
  }
}

/** A private file, shown in the browser and never cached by anything shared. */
/** `download`: save it (attachment) instead of opening it in the browser. */
export function privateFile(body: Uint8Array, mime: string, filename: string, download = false) {
  return new Response(Buffer.from(body), {
    headers: {
      "content-type": mime,
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${filename.replace(/[^\w.\- ]/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

/** Route handlers for anyone signed in, techs included (they check access in the service). */
export async function staffRoute(fn: (user: StaffActor) => Promise<Response>): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  try {
    return await fn(user);
  } catch (e) {
    return jsonError(e);
  }
}

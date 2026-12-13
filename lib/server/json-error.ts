import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/services/actor";

/** Errors as JSON for upload and paperwork routes. Only our own messages reach the browser. */
export function jsonError(e: unknown) {
  if (e instanceof ValidationError) return Response.json({ error: e.message, field: (e as { field?: string }).field }, { status: 400 });
  if (e instanceof NotFoundError) return Response.json({ error: e.message }, { status: 404 });
  if (e instanceof ForbiddenError) return Response.json({ error: e.message }, { status: 403 });
  console.error(e);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

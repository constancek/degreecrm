import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/ui/action-button";
import { formatDateTime } from "@/lib/format";
import { PHOTO_CATEGORY_LABEL, getPhoto, photoCategoryOf, photoPlace, photoTargets } from "@/lib/services/photos";
import { requireUser } from "@/lib/session";
import { deletePhotoAction } from "../actions";
import { PhotoNote, RefilePhoto } from "./photo-tools";

export const metadata: Metadata = { title: "Photo" };

export default async function PhotoPage({ params }: PageProps<"/photos/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const p = await getPhoto(user, id);
  const place = photoPlace(p);
  const cat = photoCategoryOf(p);
  const value = p.leadId ? `lead:${p.leadId}` : p.dealId ? `deal:${p.dealId}` : p.jobId ? `job:${p.jobId}` : "";
  const targets = await photoTargets(user, p.companyId);
  const current = place.href ? { value, label: place.label, sub: "" } : null;
  if (current && cat === "estimate" && !targets.estimates.some((c) => c.value === value)) targets.estimates.unshift(current);
  if (current && cat === "project" && !targets.projects.some((c) => c.value === value)) targets.projects.unshift(current);
  const back = value ? `/photos?${value.replace(":", "=")}` : "/photos?category=uncategorized";
  const canDelete = p.uploadedById === user.id || user.role !== "tech";

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={back} className="text-sm underline">
        ← Back to photos
      </Link>
      <a href={`/photos/${p.id}/image`} target="_blank" rel="noreferrer" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element -- private photo streamed after an access check */}
        <img src={`/photos/${p.id}/image`} alt={`${PHOTO_CATEGORY_LABEL[cat]} photo: ${place.label}`} className="max-h-[70vh] w-full border border-gray-300 bg-gray-100 object-contain" />
      </a>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-gray-600">Category</dt>
        <dd>{PHOTO_CATEGORY_LABEL[cat]}</dd>
        <dt className="text-gray-600">Filed on</dt>
        <dd>{place.href ? <Link href={place.href} className="underline">{place.label}</Link> : "Nothing yet"}</dd>
        <dt className="text-gray-600">Taken</dt>
        <dd>
          {formatDateTime(p.takenAt)}
          {p.uploadedByName && ` by ${p.uploadedByName}`}
        </dd>
        <dt className="text-gray-600">Company</dt>
        <dd>{p.company.name}</dd>
      </dl>
      <PhotoNote id={p.id} note={p.note} />
      <RefilePhoto id={p.id} category={cat} value={value} estimates={targets.estimates} projects={targets.projects} />
      {canDelete && (
        <ActionButton className="btn-secondary text-red-700" ask="Delete this photo? This can't be undone." action={deletePhotoAction.bind(null, p.id, back)}>
          Delete photo
        </ActionButton>
      )}
    </div>
  );
}

import Link from "next/link";
import { listPhotos } from "@/lib/services/photos";
import type { StaffActor } from "@/lib/session";

/** The newest photos on one estimate / project, with "Take photos" and "See all" (record pages). */
export async function RecordPhotos({ user, lead, deal, job, title = "Photos" }: { user: StaffActor; lead?: string; deal?: string; job?: string; title?: string }) {
  const key = job ? `job=${job}` : deal ? `deal=${deal}` : `lead=${lead}`;
  const { photos, total } = await listPhotos(user, { leadId: lead, dealId: deal, jobId: job, take: 8 }).catch(() => ({ photos: [], total: 0 }));
  return (
    <section className="card space-y-3 p-4" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">
          {title} {total > 0 && <span className="code text-sm text-gray-600">{total}</span>}
        </h2>
        <span className="flex gap-2">
          {total > 0 && (
            <Link href={`/photos?${key}`} className="btn-secondary px-3 py-1 text-sm">
              See all
            </Link>
          )}
          <Link href={`/photos/take?${key}`} className="btn-primary px-3 py-1 text-sm">
            Take photos
          </Link>
        </span>
      </div>
      {photos.length === 0 ? (
        <p className="text-sm text-gray-600">No photos yet.</p>
      ) : (
        <ul className="grid grid-cols-4 gap-2">
          {photos.map((p) => (
            <li key={p.id}>
              <Link href={`/photos/${p.id}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- private photo streamed after an access check */}
                <img src={`/photos/${p.id}/image?size=thumb`} alt={p.note || "Site photo"} loading="lazy" className="aspect-square w-full border border-gray-300 object-cover" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

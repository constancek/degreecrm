import type { Metadata } from "next";
import Link from "next/link";
import { PHOTO_CATEGORIES, PHOTO_CATEGORY_LABEL, listPhotos, photoCategoryOf, photoChoice, photoCounts, photoPlace, type PhotoCategory } from "@/lib/services/photos";
import { photoCompany } from "./company";

export const metadata: Metadata = { title: "Photos" };

const dayOf = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(d);

/** All photos of the picked company, by tab (?category=), or one record's (?lead= / ?deal= / ?job=). Newest first. */
export default async function PhotosPage({ searchParams }: PageProps<"/photos">) {
  const { user, company } = await photoCompany();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const category = PHOTO_CATEGORIES.includes(one("category") as PhotoCategory) ? (one("category") as PhotoCategory) : undefined;
  const record = one("job") ? `job:${one("job")}` : one("deal") ? `deal:${one("deal")}` : one("lead") ? `lead:${one("lead")}` : "";
  const found = record ? await photoChoice(user, record) : null;
  const take = Math.min(Number(one("show")) || 120, 1000);
  const filter = found
    ? { leadId: one("lead") || undefined, dealId: one("deal") || undefined, jobId: one("job") || undefined, take }
    : { companyId: company.id, category, take };
  const [{ photos, total }, counts] = await Promise.all([listPhotos(user, filter), found ? null : photoCounts(user, company.id)]);

  const tabHref = (c?: PhotoCategory) => (c ? `/photos?category=${c}` : "/photos");
  const takeHref = found ? `/photos/take?${record.replace(":", "=")}` : category && category !== "uncategorized" ? `/photos/take?category=${category}` : "/photos/take";
  const days: { day: string; items: typeof photos }[] = [];
  for (const p of photos) {
    const day = dayOf(p.takenAt);
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1)!.items.push(p);
  }
  const more = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && k !== "show" ? [[k, v]] : [])));
  more.set("show", String(take + 120));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{found ? `Photos: ${found.choice.label}` : "Photos"}</h1>
          <p className="text-sm text-gray-600">{found ? found.choice.sub : company.name}</p>
        </div>
        <Link href={takeHref} className="btn-primary">
          Take photos
        </Link>
      </div>

      {found ? (
        <Link href="/photos" className="text-sm underline">
          All photos
        </Link>
      ) : (
        <nav aria-label="Photo categories" className="flex flex-wrap gap-1 border-b border-gray-300">
          {[undefined, ...PHOTO_CATEGORIES].map((c) => {
            const on = c === category;
            return (
              <Link key={c ?? "all"} href={tabHref(c)} aria-current={on ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2 text-sm ${on ? "border-gray-900 font-medium" : "border-transparent text-gray-600"}`}>
                {c ? PHOTO_CATEGORY_LABEL[c] : "All"} <span className="code text-xs">{counts?.[c ?? "all"]}</span>
              </Link>
            );
          })}
        </nav>
      )}

      {photos.length === 0 ? (
        <p className="text-sm text-gray-600">{found ? "No photos here yet." : category ? `No ${PHOTO_CATEGORY_LABEL[category].toLowerCase()} photos yet.` : "No photos yet. Tap Take photos to add some."}</p>
      ) : (
        days.map((d) => (
          <section key={d.day} className="space-y-2" aria-label={d.day}>
            <h2 className="text-sm font-medium text-gray-700">{d.day}</h2>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {d.items.map((p) => {
                const place = photoPlace(p);
                const cat = photoCategoryOf(p);
                return (
                  <li key={p.id}>
                    <Link href={`/photos/${p.id}`} className="block space-y-1">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private photo streamed after an access check */}
                      <img src={`/photos/${p.id}/image?size=thumb`} alt={`${PHOTO_CATEGORY_LABEL[cat]} photo: ${place.label}`} loading="lazy" className="aspect-square w-full border border-gray-300 object-cover" />
                      {!found && (
                        <span className="block truncate text-xs text-gray-700">
                          {cat === "uncategorized" ? "Uncategorized" : place.label}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {total > photos.length && (
        <Link href={`/photos?${more}`} className="btn-secondary inline-block">
          Show more ({total - photos.length} left)
        </Link>
      )}
    </div>
  );
}

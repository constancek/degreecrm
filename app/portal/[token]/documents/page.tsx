import { IconBuilding, IconDoc } from "@/components/portal/icons";
import { PortalHeading, PortalShell } from "@/components/portal/portal-shell";
import { documentCategoryLabel } from "@/lib/company-look";
import { portalDocuments } from "@/lib/services/portal";
import { PortalNotFound, portalMetadata } from "../portal-parts";

export const metadata = portalMetadata("Company Documents");

/** Company Documents: one tile per category (Insurance, Warranty, W-9...), each listing its files. */
export default async function PortalDocuments({ params }: PageProps<"/portal/[token]/documents">) {
  const { token } = await params;
  const d = await portalDocuments(token);
  if (!d) return <PortalNotFound />;
  return (
    <PortalShell frame={d.portal.frame} active="documents">
      <PortalHeading title="Company Documents" sub="Our insurance, warranty and other company documents" />
      {d.groups.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white p-6 text-center text-gray-500 shadow-sm">No documents yet.</p>
      ) : (
        <ul aria-label="Document categories" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {d.groups.map((g) => (
            <li key={g.category}>
              <section aria-label={documentCategoryLabel(g.category)} className="h-full rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-xl text-white" style={{ backgroundColor: d.portal.frame.company.color || "#1f2d4d" }}>
                    <IconBuilding />
                  </span>
                  <h2 className="font-semibold text-gray-900">{documentCategoryLabel(g.category)}</h2>
                </div>
                <ul className="mt-4 space-y-2">
                  {g.files.map((f) => (
                    <li key={f.id}>
                      <a
                        href={`/portal/${token}/documents/${f.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50"
                      >
                        <IconDoc /> {f.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            </li>
          ))}
        </ul>
      )}
    </PortalShell>
  );
}

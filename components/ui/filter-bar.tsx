import Link from "next/link";

/** Filter pills + a search box that keeps the chosen filter. Plain links and a GET form, so it works without JS. */
export function FilterBar({ path, filters, filter, q, placeholder }: { path: string; filters: readonly { key: string; label: string }[]; filter: string; q: string; placeholder: string }) {
  const href = (key: string) => {
    const p = new URLSearchParams();
    if (key !== filters[0]!.key) p.set("show", key);
    if (q) p.set("q", q);
    return p.size ? `${path}?${p}` : path;
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {filters.map((f) => (
        <Link
          key={f.key}
          href={href(f.key)}
          aria-current={filter === f.key ? "page" : undefined}
          className={`rounded-full border px-3 py-1 text-sm pointer-coarse:py-2.5 ${filter === f.key ? "border-brand bg-brand text-white" : "border-gray-300 bg-white text-gray-700 hover:border-gray-500"}`}
        >
          {f.label}
        </Link>
      ))}
      <form action={path} className="w-full sm:ml-auto sm:w-64">
        {filter !== filters[0]!.key && <input type="hidden" name="show" value={filter} />}
        <input name="q" type="search" defaultValue={q} placeholder={placeholder} aria-label={placeholder} className="input py-1.5" />
      </form>
    </div>
  );
}

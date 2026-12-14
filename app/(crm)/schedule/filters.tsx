"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

type Option = { value: string; label: string };

/** A filter dropdown that changes the page address (so the view can be bookmarked and shared). */
export function FilterSelect({ name, label, options }: { name: string; label: string; options: Option[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (
    <select
      aria-label={label}
      className="input w-auto"
      value={sp.get(name) ?? ""}
      onChange={(e) => {
        const next = new URLSearchParams(sp);
        if (e.target.value) next.set(name, e.target.value);
        else next.delete(name);
        router.push(`${path}?${next}`);
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

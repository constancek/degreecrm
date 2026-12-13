"use client";

import { useTransition } from "react";
import { switchCompanyAction } from "./company-actions";

export function CompanySwitcher({ companies, currentId }: { companies: { id: string; name: string; shortName: string }[]; currentId: string }) {
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label="Company" className="flex shrink-0 rounded-md bg-black/20 p-0.5 text-sm">
      {companies.map((c) => (
        <button
          key={c.id}
          type="button"
          disabled={pending}
          aria-pressed={c.id === currentId}
          title={c.name}
          onClick={() => c.id !== currentId && start(() => switchCompanyAction(c.id))}
          className={`rounded px-2.5 py-1 font-medium whitespace-nowrap transition pointer-coarse:py-2.5 ${c.id === currentId ? "bg-white text-gray-900" : "text-white/80 hover:text-white"}`}
        >
          {c.shortName}
        </button>
      ))}
    </div>
  );
}

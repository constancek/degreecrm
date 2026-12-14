import Link from "next/link";
import { ActionButton } from "@/components/ui/action-button";
import { labelClass } from "@/lib/job-label-colors";

type Label = { id: string; name: string; color: string };

/** Colored labels on a job or deal, with a small menu to add or remove them. `toggle` returns the bound server action. */
export function LabelPicker({ all, on, toggle }: { all: Label[]; on: Set<string>; toggle: (labelId: string, add: boolean) => () => Promise<{ error?: string } | undefined> }) {
  const labels = all.filter((l) => on.has(l.id));
  return (
    <div aria-label="Labels" role="group" className="mt-2 flex flex-wrap items-center gap-1.5">
      {labels.map((l) => (
        <span key={l.id} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${labelClass(l.color)}`}>
          {l.name}
        </span>
      ))}
      <details className="relative">
        <summary className="cursor-pointer list-none rounded-full border border-dashed border-gray-300 px-2.5 py-0.5 text-xs text-gray-600 hover:bg-gray-50">{labels.length ? "Labels" : "+ Add label"}</summary>
        <div className="absolute z-20 mt-1 w-60 space-y-1 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
          {all.length === 0 ? (
            <p className="p-1 text-xs text-gray-600">
              No labels yet.{" "}
              <Link href="/settings?section=labels" className="text-brand underline">
                Set them up in Settings
              </Link>
            </p>
          ) : (
            all.map((l) => (
              <ActionButton key={l.id} className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-gray-50" label={`${on.has(l.id) ? "Remove" : "Add"} label ${l.name}`} action={toggle(l.id, !on.has(l.id))}>
                <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${labelClass(l.color)}`}>{l.name}</span>
                <span aria-hidden className="text-gray-700">
                  {on.has(l.id) ? "✓" : ""}
                </span>
              </ActionButton>
            ))
          )}
        </div>
      </details>
    </div>
  );
}

/** Small read-only chips for cards and lists. */
export function LabelChips({ labels }: { labels: Label[] }) {
  if (labels.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {labels.map((l) => (
        <span key={l.id} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${labelClass(l.color)}`}>
          {l.name}
        </span>
      ))}
    </span>
  );
}

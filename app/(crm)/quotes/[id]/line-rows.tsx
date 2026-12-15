"use client";

// The proposal's line table: drag a row by its handle to reorder, and each line's attachments.

import { DndContext, closestCenter, useDraggable, useDroppable, type DragEndEvent } from "@dnd-kit/core";
import { useId, useState, useTransition } from "react";
import { useBoardSensors } from "@/lib/client/dnd-sensors";
import { Modal } from "@/lib/client/modal";
import { shrinkImage } from "@/lib/client/shrink-image";
import { ErrorText } from "@/lib/client/use-keep-form";

type Result = { error?: string; ok?: string } | undefined;

/** Wraps the table. Dropping a row on another puts it in that row's place. */
export function SortLines({ ids, action, children }: { ids: string[]; action: (ids: string[]) => Promise<Result>; children: React.ReactNode }) {
  const sensors = useBoardSensors();
  const dndId = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || over.id === active.id) return;
    const next = ids.filter((x) => x !== active.id);
    next.splice(ids.indexOf(String(over.id)), 0, String(active.id));
    start(async () => setError((await action(next))?.error ?? ""));
  };
  return (
    <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <div aria-busy={pending} className={pending ? "opacity-60" : undefined}>
        {children}
      </div>
      <ErrorText text={error} />
    </DndContext>
  );
}

export function SortableRow({ id, name, children }: { id: string; name: string; children: React.ReactNode }) {
  const drag = useDraggable({ id });
  const drop = useDroppable({ id });
  const t = drag.transform;
  return (
    <tr
      ref={(el) => {
        drag.setNodeRef(el);
        drop.setNodeRef(el);
      }}
      style={t ? { transform: `translateY(${t.y}px)` } : undefined}
      className={`border-b border-gray-100 align-top ${drag.isDragging ? "relative z-20 bg-white shadow-lg" : drop.isOver ? "bg-blue-50" : ""}`}
    >
      <td className="w-8 py-2 pr-1">
        <button type="button" className="icon-btn cursor-grab touch-none active:cursor-grabbing" aria-label={`Drag ${name} to reorder`} {...drag.listeners} {...drag.attributes}>
          <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
            {[4, 8, 12].flatMap((y) => [6, 10].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.2" />))}
          </svg>
        </button>
      </td>
      {children}
    </tr>
  );
}

export type LineFile = { id: string; name: string; contentType: string };

/** View / add attachments of one line: tick any of the proposal's files, or add new ones. */
export function LineFiles({ name, quoteId, files, fileIds, save, upload }: { name: string; quoteId: string; files: LineFile[]; fileIds: string[]; save: (ids: string[]) => Promise<Result>; upload: (fd: FormData) => Promise<Result> }) {
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState(fileIds);
  const [adding, setAdding] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const count = fileIds.length;
  const submit = () =>
    start(async () => {
      setError("");
      const r = await save(ticked);
      if (r?.error) return setError(r.error);
      // One at a time: each upload has its own size limit.
      for (const [n, f] of adding.entries()) {
        const fd = new FormData();
        fd.set("file", await shrinkImage(f));
        const u = await upload(fd);
        if (u?.error) {
          setAdding(adding.slice(n));
          return setError(`${f.name}: ${u.error}`);
        }
      }
      setOpen(false);
    });
  return (
    <>
      <button
        type="button"
        className="mt-1 block text-xs text-brand hover:underline"
        aria-label={`Attachments on ${name}`}
        onClick={() => {
          setTicked(fileIds);
          setAdding([]);
          setError("");
          setOpen(true);
        }}
      >
        {count ? `${count} attachment${count === 1 ? "" : "s"}` : "Add attachments"}
      </button>
      {open && (
        <Modal title={`Attachments on ${name}`} onClose={() => setOpen(false)} wide>
          <div className="mt-3 space-y-4 text-sm">
            <p className="text-gray-600">Tick the files to show with this line on the customer&apos;s proposal. One file can be on several lines.</p>
            <label className="block">
              <span className="label">Add photos or PDFs</span>
              <input type="file" multiple accept="image/*,application/pdf" className="block" onChange={(e) => setAdding([...(e.target.files ?? [])])} />
            </label>
            {files.length === 0 ? (
              <p className="rounded-md bg-gray-50 p-3 text-gray-600">No files on this proposal yet.</p>
            ) : (
              <ul className="grid max-h-80 grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-4">
                {files.map((f) => (
                  <li key={f.id}>
                    <label className="block cursor-pointer border border-gray-200 p-2">
                      {f.contentType.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element -- private file, streamed by our own route
                        <img src={`/quotes/${quoteId}/files/${f.id}`} alt="" className="h-20 w-full object-cover" />
                      ) : (
                        <span className="flex h-20 items-center justify-center bg-gray-50 text-gray-500">PDF</span>
                      )}
                      <span className="mt-2 flex items-start gap-2">
                        <input type="checkbox" checked={ticked.includes(f.id)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, f.id] : t.filter((x) => x !== f.id)))} />
                        <span className="min-w-0 break-words">{f.name}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <ErrorText text={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={pending} onClick={submit}>
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

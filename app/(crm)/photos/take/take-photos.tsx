"use client";

import { useEffect, useRef, useState } from "react";
import { shrinkImage } from "@/lib/client/shrink-image";
import { QUEUE_EVENT, enqueuePhoto, newClientId, queued, removeQueued, retryAsUncategorized, type QueuedPhoto } from "@/lib/client/photo-queue";
import { RecordPicker, type Choice } from "../record-picker";

type Category = "estimate" | "project" | "uncategorized";
const CATEGORIES: { id: Category; label: string }[] = [
  { id: "estimate", label: "Estimate" },
  { id: "project", label: "Project" },
  { id: "uncategorized", label: "Uncategorized" },
];

type Shot = { clientId: string; url: string; where: string };

/**
 * Pick where the photos go, then shoot. Every photo is shrunk and saved on the phone first (the outbox), then uploads
 * on its own; the camera is ready for the next one right away.
 */
export function TakePhotos({ companyId, companyName, estimates, projects, initial }: { companyId: string; companyName: string; estimates: Choice[]; projects: Choice[]; initial: { category: Category; value: string } }) {
  const [category, setCategory] = useState<Category>(initial.category);
  const [value, setValue] = useState(initial.value);
  const [shots, setShots] = useState<Shot[]>([]);
  const [waiting, setWaiting] = useState<QueuedPhoto[]>([]);
  const [busy, setBusy] = useState(0);
  const [problem, setProblem] = useState("");
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const load = () => void queued().then(setWaiting, () => setWaiting([]));
    load();
    window.addEventListener(QUEUE_EVENT, load);
    return () => window.removeEventListener(QUEUE_EVENT, load);
  }, []);

  const choices = category === "estimate" ? estimates : category === "project" ? projects : [];
  const picked = choices.find((c) => c.value === value);
  const ready = category === "uncategorized" || Boolean(picked);

  async function add(files: FileList | null) {
    if (!files?.length || !ready) return;
    setProblem("");
    const list = Array.from(files);
    setBusy((n) => n + list.length);
    const [kind, id] = value.split(":");
    const links = category === "uncategorized" ? {} : kind === "lead" ? { leadId: id } : kind === "deal" ? { dealId: id } : { jobId: id };
    for (const file of list) {
      try {
        if (!file.type.startsWith("image/")) throw new Error("not an image");
        const [photo, thumb] = await Promise.all([shrinkImage(file, 1800, 0.85), shrinkImage(file, 400, 0.7)]);
        const clientId = newClientId();
        // A photo from the library keeps when it was taken; a new one is "now".
        const takenAt = file.lastModified && file.lastModified < Date.now() ? file.lastModified : Date.now();
        await enqueuePhoto({ clientId, category, companyId, ...links, takenAt, photo, thumb });
        setShots((s) => [{ clientId, url: URL.createObjectURL(thumb), where: picked?.label ?? "Uncategorized" }, ...s]);
      } catch {
        setProblem("A photo couldn't be saved on this phone. Try taking it again.");
      } finally {
        setBusy((n) => n - 1);
      }
    }
  }

  const waitingIds = new Set(waiting.map((w) => w.clientId));
  const refused = waiting.filter((w) => w.error);

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Take photos</h1>
        <p className="text-sm text-gray-600">{companyName}</p>
      </div>

      <fieldset>
        <legend className="label">Category</legend>
        <div className="grid grid-cols-3 border border-gray-900" role="radiogroup" aria-label="Category">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={category === c.id}
              className={`px-2 py-3 text-sm font-medium ${category === c.id ? "rounded-md bg-brand text-white" : "bg-white text-gray-900"}`}
              onClick={() => {
                setCategory(c.id);
                if (c.id !== category) setValue("");
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      </fieldset>

      {category === "estimate" && <RecordPicker label="Estimate" choices={estimates} value={value} onChange={setValue} empty="No open estimates you can add photos to." />}
      {category === "project" && <RecordPicker label="Project" choices={projects} value={value} onChange={setValue} empty="No jobs you can add photos to." />}
      {category === "uncategorized" && <p className="text-sm text-gray-600">Saved without a job. File them later from Photos.</p>}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-primary py-4 text-base" disabled={!ready} onClick={() => camera.current?.click()}>
          Take photo
        </button>
        <button type="button" className="btn-secondary py-4 text-base" disabled={!ready} onClick={() => library.current?.click()}>
          From library
        </button>
        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          aria-label="Camera"
          tabIndex={-1}
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={library}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Photo library"
          tabIndex={-1}
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {!ready && <p className="text-sm text-gray-600">Pick the {category} first.</p>}
      {busy > 0 && <p className="text-sm text-gray-600" role="status">Saving {busy} photo{busy === 1 ? "" : "s"}…</p>}
      {problem && <p className="text-sm text-red-700" role="alert">{problem}</p>}

      {refused.length > 0 && (
        <section className="space-y-2 border border-red-700 p-3">
          <h2 className="font-medium text-red-700">Couldn&rsquo;t upload</h2>
          {refused.map((w) => (
            <div key={w.clientId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{w.error}</span>
              <span className="flex gap-2">
                <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => void retryAsUncategorized(w.clientId)}>
                  Save as Uncategorized
                </button>
                <button
                  type="button"
                  className="btn-secondary px-2 py-1 text-xs"
                  onClick={() => {
                    if (confirm("Delete this photo from the phone? It never reached the CRM.")) void removeQueued(w.clientId).then(() => window.dispatchEvent(new Event(QUEUE_EVENT)));
                  }}
                >
                  Delete
                </button>
              </span>
            </div>
          ))}
        </section>
      )}

      {shots.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Taken just now ({shots.length})</h2>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {shots.map((s) => {
              const state = !waitingIds.has(s.clientId) ? "Uploaded" : waiting.find((w) => w.clientId === s.clientId)?.error ? "Not uploaded" : "Waiting";
              return (
                <li key={s.clientId} className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of a photo still on the phone */}
                  <img src={s.url} alt={`Photo for ${s.where}`} className="aspect-square w-full border border-gray-300 object-cover" />
                  <span className={`block text-xs ${state === "Uploaded" ? "text-green-700" : state === "Waiting" ? "text-gray-600" : "text-red-700"}`}>{state}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

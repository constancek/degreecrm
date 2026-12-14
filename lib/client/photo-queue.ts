// The phone's photo outbox (browser only). Each photo is saved in IndexedDB the moment it's taken, then uploaded;
// it leaves the outbox only once the server has it. No signal = it waits and retries (on "online", on a timer and
// whenever the app opens). The server treats a repeated clientId as the same photo, so a retry never doubles one.

export type QueuedPhoto = {
  clientId: string;
  category: "estimate" | "project" | "uncategorized";
  companyId: string;
  leadId?: string;
  dealId?: string;
  jobId?: string;
  takenAt: number;
  photo: Blob;
  thumb: Blob;
  attempts: number;
  /** Set when the server refused it for good (e.g. the job was deleted); shown to the user, not retried. */
  error?: string;
};

const DB = "degreecrm-photos";
const STORE = "outbox";
export const QUEUE_EVENT = "photos:queue";
export const UPLOADED_EVENT = "photos:uploaded";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "clientId" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const queued = () => run<QueuedPhoto[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedPhoto[]>);
const put = (p: QueuedPhoto) => run("readwrite", (s) => s.put(p));
export const removeQueued = (clientId: string) => run("readwrite", (s) => s.delete(clientId));

const changed = () => window.dispatchEvent(new Event(QUEUE_EVENT));

export function newClientId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function enqueuePhoto(p: Omit<QueuedPhoto, "attempts">) {
  await put({ ...p, attempts: 0 });
  changed();
  void flushQueue();
}

let flushing: Promise<void> | null = null;
let again = false;

/**
 * Uploads everything waiting, one at a time. Safe to call often: only one run goes at once, and a call during a run
 * (a photo added after the run read the list) makes it go round once more.
 */
export function flushQueue(): Promise<void> {
  if (flushing) {
    again = true;
    return flushing;
  }
  flushing = (async () => {
    do {
      again = false;
      await doFlush();
    } while (again && (typeof navigator === "undefined" || navigator.onLine !== false));
  })().finally(() => (flushing = null));
  return flushing;
}

async function doFlush() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const items = (await queued()).filter((p) => !p.error).sort((a, b) => a.takenAt - b.takenAt);
  for (const p of items) {
    const form = new FormData();
    form.set("photo", p.photo, "photo.jpg");
    form.set("thumb", p.thumb, "thumb.jpg");
    for (const k of ["clientId", "category", "companyId", "leadId", "dealId", "jobId"] as const) if (p[k]) form.set(k, String(p[k]));
    form.set("takenAt", String(p.takenAt));
    let res: Response;
    try {
      res = await fetch("/photos/upload", { method: "POST", body: form, headers: { "x-photo-upload": "1" }, credentials: "same-origin" });
    } catch {
      // No signal (or it dropped mid-upload): keep it, try again later.
      await put({ ...p, attempts: p.attempts + 1 });
      changed();
      return;
    }
    if (res.ok) {
      await removeQueued(p.clientId);
      changed();
      window.dispatchEvent(new CustomEvent(UPLOADED_EVENT, { detail: p.clientId }));
    } else if (res.status === 401 || res.status >= 500) {
      // Signed out, or the server is having a moment: keep it and stop for now.
      await put({ ...p, attempts: p.attempts + 1 });
      changed();
      return;
    } else {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      await put({ ...p, attempts: p.attempts + 1, error: body?.error ?? "The server didn't take this photo" });
      changed();
    }
  }
}

/** A refused photo goes back as Uncategorized (to be filed later) and is tried again. */
export async function retryAsUncategorized(clientId: string) {
  const p = (await queued()).find((x) => x.clientId === clientId);
  if (!p) return;
  await put({ ...p, category: "uncategorized", leadId: undefined, dealId: undefined, jobId: undefined, error: undefined });
  changed();
  void flushQueue();
}

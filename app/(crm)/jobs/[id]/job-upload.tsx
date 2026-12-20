"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { Modal } from "@/lib/client/modal";
import { finishJobUploadAction, jobFileAction, newJobFilePathAction } from "@/app/(crm)/job-extras-actions";

const MAX = 10 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/heic", "image/heif", "application/pdf"];

/**
 * "+ Add photos or PDFs" on a job: up to 10 MB each, as DripJobs. `direct` (Vercel): each file goes from the browser
 * straight to the private Blob store, then the server checks it and lists it. Otherwise it goes through the server.
 */
export function JobUpload({ jobId, direct }: { jobId: string; direct: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  async function send(files: File[]) {
    const problems: string[] = [];
    let added = 0;
    for (const [i, f] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}: ${f.name}`);
      if (!TYPES.includes(f.type)) {
        problems.push(`${f.name}: photos and PDFs only`);
        continue;
      }
      if (f.size > MAX) {
        problems.push(`${f.name}: files can be up to 10 MB`);
        continue;
      }
      try {
        if (direct) {
          const p = await newJobFilePathAction(jobId, f.name);
          if (!p.path) throw new Error(p.error ?? "Couldn't start the upload");
          await upload(p.path, f, { access: "private", handleUploadUrl: `/jobs/${jobId}/files/upload`, contentType: f.type });
          const r = await finishJobUploadAction(jobId, p.path, f.name);
          if (r?.error) throw new Error(r.error);
        } else {
          const fd = new FormData();
          fd.append("file", f);
          const r = await jobFileAction(jobId, undefined, fd);
          if (r?.error) throw new Error(r.error);
        }
        added++;
      } catch (e) {
        problems.push(`${f.name}: ${e instanceof Error ? e.message : "didn't upload"}`);
      }
    }
    setBusy("");
    setErrors(problems);
    if (added) router.refresh();
    if (!problems.length) setOpen(false);
  }

  return (
    <>
      <button type="button" className="btn-primary" onClick={() => (setErrors([]), setOpen(true))}>
        + Add photos or PDFs
      </button>
      {open && (
        <Modal title="Add photos or PDFs" onClose={() => !busy && setOpen(false)}>
          <form
            className="mt-3 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.elements.namedItem("file") as HTMLInputElement;
              const files = Array.from(input.files ?? []);
              if (files.length) void send(files);
            }}
          >
            <input type="file" name="file" multiple accept="image/*,application/pdf" aria-label="Files" className="block text-sm" required disabled={Boolean(busy)} />
            <p className="text-xs text-gray-500">Up to 10 MB each. Kept in the office; nothing is sent to the customer.</p>
            {busy && (
              <p role="status" className="text-sm text-gray-700">
                {busy}
              </p>
            )}
            {errors.length > 0 && (
              <ul role="alert" className="list-disc pl-5 text-sm text-red-700">
                {errors.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn-primary" disabled={Boolean(busy)}>
                {busy ? "Uploading…" : "Upload"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

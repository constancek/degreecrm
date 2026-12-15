"use server";

// Sales List, Jobs List and pipeline filters: saved views / presets, archive and re-open.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { message } from "@/lib/server/form";
import { setJobsArchived } from "@/lib/services/jobs-list";
import { deleteSavedView, saveView, setDealsArchived, type ViewKind } from "@/lib/services/sales-list";
import { requireOffice } from "@/lib/session";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");

const PAGES = ["/sales", "/sales/list", "/jobs", "/jobs/board"];
const pageOf = (fd: FormData) => {
  const path = s(fd, "back").split("?")[0]!;
  return PAGES.includes(path) ? path : "/sales/list";
};
function refresh() {
  revalidatePath("/sales", "layout");
  revalidatePath("/jobs", "layout");
}

/** Back to the page it came from (`back` = path + query, only our own list pages), with an error if any. */
function backTo(fd: FormData, extra: Record<string, string> = {}) {
  const [, query = ""] = s(fd, "back").split("?");
  const safe = pageOf(fd);
  const qs = new URLSearchParams(query);
  qs.delete("error");
  for (const [k, v] of Object.entries(extra)) if (v) qs.set(k, v);
  else qs.delete(k);
  const q = qs.toString();
  redirect(`${safe}${q ? `?${q}` : ""}`);
}

/** Save the filters on screen as a preset (`filters` = their query string) or the columns as a view (`columns`). */
export async function saveViewAction(companyId: string, kind: ViewKind, fd: FormData) {
  const user = await requireOffice();
  let id = "";
  try {
    const data = kind.endsWith("_columns") ? { columns: s(fd, "columns").split(",") } : Object.fromEntries(new URLSearchParams(s(fd, "filters")));
    id = (await saveView(user, companyId, kind, s(fd, "name"), data)).id;
  } catch (e) {
    return backTo(fd, { error: message(e) });
  }
  refresh();
  // Show what was saved: a preset replaces the filters in the address; a view replaces the column list.
  if (kind.endsWith("_filters")) redirect(`${pageOf(fd)}?preset=${id}`);
  backTo(fd, { view: id, cols: "" });
}

export async function deleteViewAction(id: string, fd: FormData) {
  const user = await requireOffice();
  try {
    await deleteSavedView(user, id);
  } catch (e) {
    return backTo(fd, { error: message(e) });
  }
  refresh();
  backTo(fd, { preset: "", view: "" });
}

export async function bulkArchiveDealsAction(companyId: string, fd: FormData) {
  const user = await requireOffice();
  try {
    await setDealsArchived(user, companyId, fd.getAll("id").map(String), true);
  } catch (e) {
    return backTo(fd, { error: message(e) });
  }
  refresh();
  backTo(fd);
}

export async function reopenDealAction(companyId: string, id: string) {
  const user = await requireOffice();
  try {
    await setDealsArchived(user, companyId, [id], false);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: "Re-opened" };
}

export async function bulkArchiveJobsAction(companyId: string, fd: FormData) {
  const user = await requireOffice();
  try {
    await setJobsArchived(user, companyId, fd.getAll("id").map(String), true);
  } catch (e) {
    return backTo(fd, { error: message(e) });
  }
  refresh();
  backTo(fd);
}

export async function reopenJobAction(companyId: string, id: string) {
  const user = await requireOffice();
  try {
    await setJobsArchived(user, companyId, [id], false);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: "Re-opened" };
}

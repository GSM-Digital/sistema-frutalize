"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { isUuid } from "@/lib/inventory/validation";
import {
  parseSupportQueueQuery,
  supportPath,
  supportQueueHref,
} from "@/lib/support/queue";
import {
  canManageSupport,
  isSupportReportStatus,
  type SupportReport,
} from "@/lib/support/types";

function supportRedirect(form: FormData, result: "salvo" | "erro"): never {
  const query = parseSupportQueueQuery({
    status: String(form.get("filterStatus") ?? ""),
    q: String(form.get("q") ?? ""),
    ordem: String(form.get("order") ?? ""),
    pagina: String(form.get("page") ?? ""),
  });
  const href = supportQueueHref(query);
  const params = new URLSearchParams(
    href.includes("?") ? href.slice(href.indexOf("?") + 1) : "",
  );
  if (query.page > 1) params.set("pagina", String(query.page));
  params.set(result, "1");
  revalidatePath(supportPath);
  redirect(`${supportPath}?${params}`);
}

export async function updateSupportReport(form: FormData) {
  const { supabase, member } = await requireStaff();
  if (!canManageSupport(member.role)) supportRedirect(form, "erro");

  const id = form.get("id");
  const status = String(form.get("status"));
  const currentStatus = String(form.get("currentStatus"));
  const noteRaw = String(form.get("resolution_note") ?? "").trim();
  const currentNote = String(form.get("currentNote") ?? "").trim();
  const note = noteRaw.length ? noteRaw : null;

  if (
    !isUuid(id) ||
    !isSupportReportStatus(status) ||
    !isSupportReportStatus(currentStatus) ||
    noteRaw.length > 4000
  )
    supportRedirect(form, "erro");

  if (status === currentStatus && (note ?? "") === currentNote)
    supportRedirect(form, "erro");

  const { data, error } = await supabase
    .from("support_reports")
    .update({
      status: status as SupportReport["status"],
      resolution_note: note,
    })
    .eq("id", id)
    .eq("status", currentStatus)
    .select("id")
    .maybeSingle();

  supportRedirect(form, data && !error ? "salvo" : "erro");
}

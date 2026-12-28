import type { SearchParams } from "@/lib/inventory/types";
import { listParams } from "@/lib/inventory/validation";
import {
  isSupportQueueStatus,
  supportQueueBucket,
  supportQueueStatuses,
  type SupportQueueStatus,
  type SupportReport,
  type SupportReportStatus,
} from "./types";

export const supportPath = "/dashboard/suporte";

export type SupportQueueFilter = "all" | SupportQueueStatus;

export type SupportQueueQuery = {
  status: SupportQueueFilter;
  q: string;
  page: number;
  from: number;
  to: number;
  pattern: string;
  ascending: boolean;
};

export type SupportStatusCounts = Record<SupportQueueStatus, number> & {
  all: number;
};

export function parseSupportQueueQuery(
  params: SearchParams,
): SupportQueueQuery {
  const { q, page, from, to, pattern } = listParams(params);
  const status =
    params.status === "all" || params.status === undefined
      ? "all"
      : typeof params.status === "string" && isSupportQueueStatus(params.status)
        ? params.status
        : "all";
  return {
    status,
    q,
    page,
    from,
    to,
    pattern,
    ascending: params.ordem === "asc",
  };
}

export function supportSearchFilter(pattern: string) {
  const quoted = `"${pattern.replaceAll('"', '\\"')}"`;
  return [
    `description.ilike.${quoted}`,
    `author_name.ilike.${quoted}`,
    `author_email.ilike.${quoted}`,
    `source_path.ilike.${quoted}`,
    `resolution_note.ilike.${quoted}`,
    `error_context->>error_message.ilike.${quoted}`,
    `error_context->>action.ilike.${quoted}`,
  ].join(",");
}

export function supportStatusFilterValues(
  status: SupportQueueFilter,
): SupportReportStatus[] | null {
  if (status === "all") return null;
  if (status === "done") return ["done", "discarded"];
  return [status];
}

export function countSupportReports(
  reports: Pick<SupportReport, "status">[],
): SupportStatusCounts {
  const counts: SupportStatusCounts = {
    all: reports.length,
    todo: 0,
    in_review: 0,
    in_progress: 0,
    done: 0,
  };
  for (const report of reports) {
    counts[supportQueueBucket(report.status)] += 1;
  }
  return counts;
}

export function supportQueueHref(
  query: Pick<SupportQueueQuery, "status" | "q" | "ascending">,
  status: SupportQueueFilter = query.status,
) {
  const params = new URLSearchParams();
  if (status !== "all") params.set("status", status);
  if (query.q) params.set("q", query.q);
  if (query.ascending) params.set("ordem", "asc");
  const search = params.toString();
  return search ? `${supportPath}?${search}` : supportPath;
}

export function supportQueueFilterValues(query: SupportQueueQuery) {
  return {
    status: query.status === "all" ? "" : query.status,
    q: query.q,
    ordem: query.ascending ? "asc" : "desc",
  };
}

export const supportQueueStatusEntries = Object.entries(
  supportQueueStatuses,
) as [SupportQueueStatus, string][];

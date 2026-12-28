export const reportCategories = {
  problem: "Problema",
  suggestion: "Sugestão",
  other: "Outros",
} as const;

export const supportQueueStatuses = {
  todo: "A fazer",
  in_review: "Em análise",
  in_progress: "Em andamento",
  done: "Finalizados",
} as const;

export const reportStatuses = {
  ...supportQueueStatuses,
  discarded: "Descartado",
} as const;

export type SupportQueueStatus = keyof typeof supportQueueStatuses;
export type SupportReportStatus = keyof typeof reportStatuses;

export type SupportReport = {
  id: string;
  author_id: string;
  author_email: string;
  author_name: string | null;
  source_path: string | null;
  category: keyof typeof reportCategories;
  status: SupportReportStatus;
  description: string;
  attachments: string[];
  resolution_note: string | null;
  error_context: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

export const supportBucket = "frutalize-support";
export const supportImageLimit = 3.5 * 1024 * 1024;

export function canManageSupport(role?: string | null) {
  return role === "admin" || role === "manager";
}

export function isSupportQueueStatus(
  value: string,
): value is SupportQueueStatus {
  return Object.hasOwn(supportQueueStatuses, value);
}

export function isSupportReportStatus(
  value: string,
): value is SupportReportStatus {
  return Object.hasOwn(reportStatuses, value);
}

export function supportStatusLabel(status: SupportReportStatus) {
  return reportStatuses[status];
}

export function supportQueueBucket(
  status: SupportReportStatus,
): SupportQueueStatus {
  return status === "discarded" ? "done" : status;
}

"use client";

import { ReportTrigger } from "@/components/support/report-dialog";

export function ErrorAlert({
  message,
  action,
  details,
  className = "form-error",
  reportable = true,
}: {
  message: string;
  action?: string;
  details?: Record<string, unknown>;
  className?: string;
  reportable?: boolean;
}) {
  if (!message) return null;
  return (
    <div className={`error-alert ${className}`} role="alert">
      <p className="error-alert-message">{message}</p>
      {reportable && (
        <ReportTrigger
          className="error-alert-report"
          errorContext={{
            action: action ?? "ação na tela atual",
            errorMessage: message,
            details,
          }}
        >
          Reportar problema
        </ReportTrigger>
      )}
    </div>
  );
}

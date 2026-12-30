"use client";

import { useState, type ReactNode } from "react";

export function MoreOptions({
  label = "Mais opções",
  hasInitialValues = false,
  hasError = false,
  className = "",
  children,
}: {
  label?: string;
  hasInitialValues?: boolean;
  hasError?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(hasInitialValues || hasError);
  const isOpen = open || hasError;

  return (
    <details
      className={`more-options ${className}`.trim()}
      open={isOpen}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onInvalidCapture={() => setOpen(true)}
    >
      <summary className="more-options-summary">
        <span>{label}</span>
        <span className="collapsible-filters-chevron" aria-hidden="true" />
      </summary>
      <div className="more-options-body">{children}</div>
    </details>
  );
}

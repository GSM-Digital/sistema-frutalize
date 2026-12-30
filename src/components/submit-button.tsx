"use client";

import { useFormStatus } from "react-dom";

export function SubmitButton({
  children,
  disabled = false,
  variant = "primary",
  pendingLabel = "Aguarde…",
  className = "",
}: {
  children: React.ReactNode;
  disabled?: boolean;
  variant?: "primary" | "danger" | "secondary";
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      className={`btn btn-${variant} ${className}`.trim()}
      type="submit"
      disabled={disabled || pending}
      aria-disabled={disabled || pending}
      aria-busy={pending}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

"use client";

import { useFormStatus } from "react-dom";

export function SubmitButton({
  children,
  disabled = false,
  variant = "primary",
}: {
  children: React.ReactNode;
  disabled?: boolean;
  variant?: "primary" | "danger";
}) {
  const { pending } = useFormStatus();
  return (
    <button
      className={`btn btn-${variant}`}
      type="submit"
      disabled={disabled || pending}
      aria-disabled={disabled || pending}
    >
      {pending ? "Aguarde…" : children}
    </button>
  );
}

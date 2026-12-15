"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { SecretInput } from "@/components/secret-input";
import { SubmitButton } from "@/components/submit-button";
import {
  credentialMismatch,
  credentialsMatch,
} from "@/lib/credential-confirmation";

export function ConfirmedSecretForm({
  kind,
  action,
  className = "account-password-form",
  saveLabel,
  children,
  help,
}: {
  kind: keyof typeof credentialMismatch;
  action: (form: FormData) => Promise<void>;
  className?: string;
  saveLabel: string;
  children?: ReactNode;
  help?: ReactNode;
}) {
  const [error, setError] = useState("");
  const errorId = useId();
  const pin = kind === "pin";
  const constraints = pin
    ? {
        autoComplete: "off",
        inputMode: "numeric" as const,
        pattern: "[0-9]{4}",
        minLength: 4,
        maxLength: 4,
      }
    : { autoComplete: "new-password", minLength: 8, maxLength: 128 };

  function submit(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const data = new FormData(form);
    if (credentialsMatch(data.get(kind), data.get("confirmation"))) return;
    event.preventDefault();
    setError(credentialMismatch[kind]);
    form.querySelector<HTMLInputElement>('input[name="confirmation"]')?.focus();
  }

  return (
    <form
      action={action}
      className={className}
      onSubmit={submit}
      onChange={() => setError("")}
    >
      {children}
      <SecretInput
        {...constraints}
        name={kind}
        label={pin ? "Novo PIN operacional" : "Nova senha de acesso"}
        visibilityLabel={pin ? "novo PIN operacional" : "nova senha de acesso"}
        required
      />
      <SecretInput
        {...constraints}
        name="confirmation"
        label={pin ? "Confirme o PIN" : "Confirme a nova senha"}
        visibilityLabel={
          pin ? "confirmação do PIN" : "confirmação da nova senha"
        }
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        required
      />
      {error && (
        <p id={errorId} className="account-error" role="alert">
          {error}
        </p>
      )}
      {help}
      <SubmitButton>{saveLabel}</SubmitButton>
    </form>
  );
}

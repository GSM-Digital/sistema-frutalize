"use client";

import { useId, useState, type ComponentProps } from "react";
import { SecretVisibilityToggle } from "@/components/secret-visibility-toggle";

type SecretInputProps = Omit<ComponentProps<"input">, "id" | "type"> & {
  label: string;
  visibilityLabel: string;
};

export function SecretInput({
  label,
  visibilityLabel,
  ...input
}: SecretInputProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);

  return (
    <div className="grid gap-1.5">
      <label htmlFor={id}>{label}</label>
      <div className="account-secret-input relative">
        <input
          {...input}
          id={id}
          type={visible ? "text" : "password"}
          autoCapitalize="none"
          spellCheck={false}
        />
        <SecretVisibilityToggle
          inputId={id}
          label={visibilityLabel}
          visible={visible}
          onToggle={() => setVisible((current) => !current)}
        />
      </div>
    </div>
  );
}

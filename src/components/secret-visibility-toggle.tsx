"use client";

import { Icon } from "@/components/inventory/icon";

export function SecretVisibilityToggle({
  inputId,
  label,
  visible,
  onToggle,
}: {
  inputId: string;
  label: string;
  visible: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="secret-visibility-toggle"
      aria-controls={inputId}
      aria-label={`${visible ? "Ocultar" : "Mostrar"} ${label}`}
      onPointerDown={(event) => {
        if (document.activeElement?.id === inputId) event.preventDefault();
      }}
      onClick={onToggle}
    >
      <Icon name={visible ? "eyeOff" : "eye"} size={20} />
    </button>
  );
}

"use client";

import { useState, type InputHTMLAttributes } from "react";
import {
  applyMask,
  maskInputMode,
  maskMaxLength,
  maskMoneyBlur,
  type InputMask,
} from "@/lib/formatters";

type MaskedInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "value" | "defaultValue"
> & {
  mask: InputMask;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};

export function MaskedInput({
  mask,
  value,
  defaultValue = "",
  onValueChange,
  onBlur,
  ...props
}: MaskedInputProps) {
  const [uncontrolled, setUncontrolled] = useState(() =>
    applyMask(mask, defaultValue),
  );
  const current = value === undefined ? uncontrolled : applyMask(mask, value);

  function update(next: string) {
    const masked = applyMask(mask, next);
    if (value === undefined) setUncontrolled(masked);
    onValueChange?.(masked);
  }

  return (
    <input
      {...props}
      value={current}
      inputMode={props.inputMode ?? maskInputMode(mask)}
      maxLength={props.maxLength ?? maskMaxLength(mask)}
      autoCapitalize={
        mask === "cnpj" || mask === "cpfCnpj"
          ? "characters"
          : props.autoCapitalize
      }
      autoComplete={
        props.autoComplete ??
        (mask === "phone" ? "tel" : mask === "cep" ? "postal-code" : "off")
      }
      onChange={(event) => update(event.currentTarget.value)}
      onBlur={(event) => {
        if (mask === "money") update(maskMoneyBlur(event.currentTarget.value));
        onBlur?.(event);
      }}
    />
  );
}

import {
  isValidCep,
  isValidCnpj,
  isValidCpf,
  isValidCpfCnpj,
  isValidEmail,
  isValidPhone,
  parseDecimal,
  parseMoney,
  type InputMask,
} from "./formatters";

export type InlineValidationOptions = {
  value: string;
  required?: boolean;
  type?: string;
  mask?: InputMask;
  inputMode?: string;
  minLength?: number;
  maxLength?: number;
  allowZero?: boolean;
  decimals?: number;
};

export function validateInlineField({
  value,
  required = false,
  type = "text",
  mask,
  inputMode,
  minLength,
  maxLength,
  allowZero = false,
  decimals = 3,
}: InlineValidationOptions): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return required ? "Preencha este campo." : "";
  }
  if (minLength && trimmed.length < minLength) {
    return `Informe pelo menos ${minLength} caracteres.`;
  }
  if (maxLength && trimmed.length > maxLength) {
    return `Informe no máximo ${maxLength} caracteres.`;
  }
  if (type === "email" && !isValidEmail(trimmed)) {
    return "Informe um e-mail válido.";
  }
  if (mask === "phone" && !isValidPhone(trimmed)) {
    return "Informe um telefone com DDD (10 ou 11 dígitos).";
  }
  if (mask === "cnpj" && !isValidCnpj(trimmed)) {
    return "Informe um CNPJ válido.";
  }
  if (mask === "cpf" && !isValidCpf(trimmed)) {
    return "Informe um CPF válido.";
  }
  if (mask === "cpfCnpj" && !isValidCpfCnpj(trimmed)) {
    return "Informe um CPF ou CNPJ válido.";
  }
  if (mask === "cep" && !isValidCep(trimmed)) {
    return "Informe um CEP com 8 dígitos.";
  }
  if (mask === "money") {
    const amount = parseMoney(trimmed);
    if (amount === null || (allowZero ? amount < 0 : amount <= 0)) {
      return "Informe um valor válido em reais, como 120,00.";
    }
  }
  if (!mask && inputMode === "decimal") {
    const parsed = parseDecimal(trimmed, decimals);
    if (parsed === null || (allowZero ? parsed < 0 : parsed <= 0)) {
      return `Informe um número válido com até ${decimals} casas decimais.`;
    }
  }
  return "";
}

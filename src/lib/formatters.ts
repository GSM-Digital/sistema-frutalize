const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type InputMask = "cnpj" | "cpf" | "cpfCnpj" | "phone" | "cep" | "money";

export function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string) {
  const email = normalizeEmail(value);
  return email.length > 0 && email.length <= 254 && emailPattern.test(email);
}

export function cnpjChars(value: string) {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 14);
}

export function formatCnpj(value: string) {
  const chars = cnpjChars(value);
  const parts = [
    chars.slice(0, 2),
    chars.slice(2, 5),
    chars.slice(5, 8),
    chars.slice(8, 12),
    chars.slice(12, 14),
  ];
  if (chars.length <= 2) return parts[0];
  if (chars.length <= 5) return `${parts[0]}.${parts[1]}`;
  if (chars.length <= 8) return `${parts[0]}.${parts[1]}.${parts[2]}`;
  if (chars.length <= 12)
    return `${parts[0]}.${parts[1]}.${parts[2]}/${parts[3]}`;
  return `${parts[0]}.${parts[1]}.${parts[2]}/${parts[3]}-${parts[4]}`;
}

function cnpjCharValue(char: string) {
  return char.charCodeAt(0) - 48;
}

function cnpjCheckDigit(chars: string, weights: number[]) {
  const sum = weights.reduce(
    (total, weight, index) => total + cnpjCharValue(chars[index]!) * weight,
    0,
  );
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function isValidCnpj(value: string) {
  const chars = cnpjChars(value);
  if (!/^[A-Z0-9]{12}\d{2}$/.test(chars)) return false;
  if (/^(.)\1+$/.test(chars)) return false;
  const first = cnpjCheckDigit(chars, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = cnpjCheckDigit(chars, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return chars[12] === String(first) && chars[13] === String(second);
}

export function formatCpf(value: string) {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9)
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function cpfCheckDigit(digits: string, factor: number) {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1)
    sum += Number(digits[index]) * (factor - index);
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

export function isValidCpf(value: string) {
  const digits = onlyDigits(value);
  if (!/^\d{11}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  return (
    digits[9] === String(cpfCheckDigit(digits.slice(0, 9), 10)) &&
    digits[10] === String(cpfCheckDigit(digits.slice(0, 10), 11))
  );
}

export function formatCpfCnpj(value: string) {
  const chars = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/[A-Z]/.test(chars) || chars.length > 11) return formatCnpj(chars);
  return formatCpf(chars);
}

export function isValidCpfCnpj(value: string) {
  const chars = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/[A-Z]/.test(chars) || chars.length > 11) return isValidCnpj(chars);
  return isValidCpf(chars);
}

export function phoneDigits(value: string) {
  let digits = onlyDigits(value);
  if (digits.startsWith("55") && digits.length >= 12) digits = digits.slice(2);
  return digits.slice(0, 11);
}

export function formatPhone(value: string) {
  const digits = phoneDigits(value);
  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10)
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function isValidPhone(value: string) {
  const digits = phoneDigits(value);
  return digits.length === 10 || digits.length === 11;
}

export function formatCep(value: string) {
  const digits = onlyDigits(value).slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function isValidCep(value: string) {
  return onlyDigits(value).length === 8;
}

export function parseMoney(value: string): number | null {
  const trimmed = value.replace(/R\$\s?/gi, "").trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (trimmed.includes(",")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(trimmed)) {
    normalized = trimmed.replace(/\./g, "");
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0 || amount > 999999999) return null;
  return amount;
}

const thousandsDotPattern = /^\d{1,3}(?:\.\d{3})+$/;
const thousandsCommaPattern = /^\d{1,3}(?:,\d{3})+$/;

// Aceita vírgula ou ponto como separador decimal. Pontos ou vírgulas usados como
// separador de milhar só valem em grupos brasileiros completos (1.234, 1.234.567).
// Um único ponto nunca é tratado como milhar, então "1.125" é sempre 1,125 e nunca 1125.
export function parseDecimal(value: string, maxDecimals = 3): number | null {
  const cleaned = value.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  let normalized = cleaned;
  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      const parts = cleaned.split(",");
      if (parts.length !== 2 || !thousandsDotPattern.test(parts[0]))
        return null;
      if (!/^\d+$/.test(parts[1])) return null;
      normalized = parts[0].replace(/\./g, "") + "." + parts[1];
    } else {
      const parts = cleaned.split(".");
      if (parts.length !== 2 || !thousandsCommaPattern.test(parts[0]))
        return null;
      if (!/^\d+$/.test(parts[1])) return null;
      normalized = parts[0].replace(/,/g, "") + "." + parts[1];
    }
  } else if (hasComma) {
    if (cleaned.split(",").length > 2) {
      if (!/^\d{1,3}(?:,\d{3}){2,}$/.test(cleaned)) return null;
      normalized = cleaned.replace(/,/g, "");
    } else {
      normalized = cleaned.replace(",", ".");
    }
  } else if (hasDot && cleaned.split(".").length > 2) {
    if (!thousandsDotPattern.test(cleaned)) return null;
    normalized = cleaned.replace(/\./g, "");
  }
  if (!new RegExp("^\\d+(?:\\.\\d{1," + maxDecimals + "})?$").test(normalized))
    return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999999999) return null;
  return parsed;
}

export function normalizeDecimalInput(value: string, maxDecimals = 3) {
  const parsed = parseDecimal(value, maxDecimals);
  if (parsed === null) return value.trim();
  return String(parsed).replace(".", ",");
}

// Inteiros aceitam ponto apenas como separador de milhar brasileiro (1.000, 12.500).
// "1.5" e "2.0" são recusados em vez de virarem 15 e 20.
export function parseIntegerInput(value: string): number | null {
  let cleaned = value.trim();
  if (!cleaned) return null;
  if (cleaned.includes(".")) {
    if (!thousandsDotPattern.test(cleaned)) return null;
    cleaned = cleaned.replace(/\./g, "");
  }
  if (!/^\d+$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function formatMoneyInput(value: string | number) {
  const amount = typeof value === "number" ? value : parseMoney(value);
  if (amount === null) {
    const raw = String(value)
      .replace(/R\$\s?/gi, "")
      .trim();
    if (!raw) return "";
    return maskMoneyTyping(raw);
  }
  return amount.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function maskMoneyTyping(value: string) {
  const cleaned = value.replace(/R\$\s?/gi, "").replace(/[^\d,.-]/g, "");
  if (!cleaned) return "";
  const unsigned = cleaned.replace(/-/g, "");
  if (!unsigned) return "";
  let integerDigits = "";
  let decimalDigits = "";
  let trailingComma = false;
  if (unsigned.includes(",")) {
    const [integerPart = "", ...decimalParts] = unsigned.split(",");
    integerDigits = integerPart.replace(/\D/g, "");
    decimalDigits = decimalParts.join("").replace(/\D/g, "").slice(0, 2);
    trailingComma = unsigned.endsWith(",") && decimalDigits.length === 0;
  } else if (
    /^\d+\.\d{1,2}$/.test(unsigned) &&
    !/^\d{1,3}(?:\.\d{3})+$/.test(unsigned)
  ) {
    const [integerPart = "", decimalPart = ""] = unsigned.split(".");
    integerDigits = integerPart.replace(/\D/g, "");
    decimalDigits = decimalPart;
  } else {
    integerDigits = unsigned.replace(/\D/g, "");
  }
  integerDigits = integerDigits.replace(/^0+(?=\d)/, "").slice(0, 9);
  if (!integerDigits && !decimalDigits && !trailingComma) return "";
  const grouped = (integerDigits || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (trailingComma) return `${grouped},`;
  if (decimalDigits) return `${grouped},${decimalDigits}`;
  return grouped;
}

export function maskMoneyBlur(value: string) {
  const amount = parseMoney(value);
  if (amount === null) return value.trim() ? maskMoneyTyping(value) : "";
  return formatMoneyInput(String(amount));
}

export function formatIsoDateBr(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export function parseBrDate(value: string) {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${iso}T12:00:00Z`);
  if (
    !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== iso
  )
    return null;
  return iso;
}

export function isPlausibleBirthDate(value: string, today: string) {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : parseBrDate(value);
  if (!iso) return false;
  const formatted = formatIsoDateBr(iso);
  if (!formatted || parseBrDate(formatted) !== iso) return false;
  if (iso > today) return false;
  const year = Number(iso.slice(0, 4));
  if (year < 1900) return false;
  return Number(today.slice(0, 4)) - year <= 120;
}

export function applyMask(mask: InputMask, value: string) {
  switch (mask) {
    case "cnpj":
      return formatCnpj(value);
    case "cpf":
      return formatCpf(value);
    case "cpfCnpj":
      return formatCpfCnpj(value);
    case "phone":
      return formatPhone(value);
    case "cep":
      return formatCep(value);
    case "money":
      return maskMoneyTyping(value);
  }
}

export function maskMaxLength(mask: InputMask) {
  switch (mask) {
    case "cnpj":
      return 18;
    case "cpf":
      return 14;
    case "cpfCnpj":
      return 18;
    case "phone":
      return 15;
    case "cep":
      return 9;
    case "money":
      return 18;
  }
}

export function maskInputMode(mask: InputMask) {
  switch (mask) {
    case "phone":
      return "tel" as const;
    case "money":
      return "decimal" as const;
    case "cnpj":
      return "text" as const;
    default:
      return "numeric" as const;
  }
}

export function displayCnpj(value: string) {
  const formatted = formatCnpj(value);
  return formatted || "";
}

export function displayPhone(value: string) {
  const formatted = formatPhone(value);
  return formatted || value.trim();
}

export function displayMoneyBr(value: number | string) {
  const amount = typeof value === "number" ? value : parseMoney(String(value));
  if (amount === null) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return String(value);
    return numeric.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }
  return amount.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

const invoiceNumberMax = 80;

/** Normaliza o número lido na foto da nota para o campo de referência. */
export function normalizeInvoiceNumber(raw: unknown) {
  if (typeof raw !== "string") return "";
  const compact = raw.replace(/\s+/g, " ").trim();
  if (!compact) return "";
  const cleaned = compact
    .replace(/^(?:nota\s*fiscal|nf(?:-?e)?|n[uú]mero|n[ºo°.])\s*[:\-]?\s*/i, "")
    .replace(/[^\w./\- ]+/g, "")
    .trim();
  return cleaned.slice(0, invoiceNumberMax);
}

export function invoiceNumbersMatch(left: string, right: string) {
  return (
    normalizeInvoiceNumber(left).toLocaleLowerCase("pt-BR") ===
    normalizeInvoiceNumber(right).toLocaleLowerCase("pt-BR")
  );
}

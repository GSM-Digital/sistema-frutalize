const invoiceNumberMax = 80;

const documentLabel =
  /^(?:danfe|nota\s*fiscal(?:\s*eletr[oô]nica)?(?:\s*(?:de\s+)?consumidor)?(?:\s*eletr[oô]nica)?|nfc-?e|nf-?c-?e|nf-?e|nf|cupom(?:\s*fiscal)?|recibo|chave(?:\s*de\s*acesso)?|n[uú]mero)\s*[:.\-]?\s*/i;

const numberLabel = /^n(?:[ºo°.]|\s*[:.\-])?\s+/i;

/** Normaliza o número lido na foto da nota para o campo de referência. */
export function normalizeInvoiceNumber(raw: unknown) {
  if (typeof raw !== "string") return "";
  let cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  for (let step = 0; step < 6; step += 1) {
    const next = cleaned
      .replace(documentLabel, "")
      .replace(numberLabel, "")
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  cleaned = cleaned
    .replace(/[^\w./\- ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, invoiceNumberMax);
}

export function invoiceNumbersMatch(left: string, right: string) {
  return (
    normalizeInvoiceNumber(left).toLocaleLowerCase("pt-BR") ===
    normalizeInvoiceNumber(right).toLocaleLowerCase("pt-BR")
  );
}

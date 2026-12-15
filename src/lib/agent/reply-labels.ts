const uuidAnnotation =
  /[ \t]+\([ \t]*(?:ID(?: interno)?:[ \t]*)?`?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}`?[ \t]*\)/gi;

/** Normaliza anotações técnicas de respostas antigas sem mudar o histórico salvo. */
export function replyWithReadableLabels(text: string) {
  return text
    .replace(uuidAnnotation, "")
    .replace(/\b(nome)[ \t]+ou[ \t]+(?:o[ \t]+)?ID\b/gi, "$1")
    .replace(/\b(fornecedor)[ \t]+\(`?supplier`?\)/gi, "$1")
    .replace(/\binterna[ \t]+\(`?internal`?\)/gi, "definida pela Frutalize")
    .replace(/\b(não se aplica)[ \t]+\(`?not_applicable`?\)/gi, "$1")
    .replace(/\b(validade)[ \t]+\(`?AAAA-MM-DD`?\)/gi, "$1 (DD/MM/AAAA)");
}

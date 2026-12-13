// Validação de anexos do assistente (pura, sem DOM).
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const extensionTypes: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  webm: "audio/webm",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
};
const allowedExact = new Set(Object.values(extensionTypes));
const allowedPrefixes = ["image/", "audio/"];

export type FileLike = { name: string; type: string; size: number };

export function resolveType(file: FileLike) {
  const declared = file.type.split(";")[0].trim().toLowerCase();
  if (declared && declared !== "application/octet-stream") return declared;
  const extension = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase() ?? "";
  return Object.hasOwn(extensionTypes, extension)
    ? extensionTypes[extension]
    : "";
}

export function isAllowedType(type: string) {
  return (
    allowedExact.has(type) ||
    allowedPrefixes.some((prefix) => type.startsWith(prefix))
  );
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function attachmentKind(
  type: string,
): "image" | "pdf" | "audio" | "file" {
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf") return "pdf";
  if (type.startsWith("audio/")) return "audio";
  return "file";
}

/** Aceita o que couber e devolve uma mensagem amigável por arquivo recusado. */
export function validateAttachments<T extends FileLike>(
  current: readonly FileLike[],
  incoming: readonly T[],
) {
  const accepted: T[] = [];
  const errors: string[] = [];
  for (const file of incoming) {
    if (current.length + accepted.length >= MAX_ATTACHMENTS) {
      errors.push(`Limite de ${MAX_ATTACHMENTS} anexos por mensagem.`);
      break;
    }
    if (file.size === 0) {
      errors.push(`"${file.name}" está vazio.`);
    } else if (file.size > MAX_ATTACHMENT_BYTES) {
      errors.push(
        `"${file.name}" tem ${formatBytes(file.size)}; o limite é ${formatBytes(MAX_ATTACHMENT_BYTES)}.`,
      );
    } else if (!isAllowedType(resolveType(file))) {
      errors.push(
        `"${file.name}": tipo não aceito. Use PDF, imagem, áudio, texto, CSV, Word ou Excel.`,
      );
    } else accepted.push(file);
  }
  return { accepted, errors };
}

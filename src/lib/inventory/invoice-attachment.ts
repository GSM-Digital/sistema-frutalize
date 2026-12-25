import type { Json } from "@/lib/inventory/types";

export type ReceiptAttachment = {
  id: string;
  mime_type: string;
  object_name: string;
  kind: string | null;
  receipt_id: string | null;
  lot_id: string | null;
};

export type InvoiceFileKind = "image" | "pdf" | "other";

function asText(value: Json | undefined) {
  return typeof value === "string" ? value : "";
}

function extensionOf(objectName: string) {
  const match = objectName.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? "";
}

export function invoiceFileKind(attachment: {
  mime_type?: string | null;
  object_name?: string | null;
}): InvoiceFileKind {
  const mime = attachment.mime_type?.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = extensionOf(attachment.object_name ?? "");
  if (mime === "application/pdf" || extension === "pdf") return "pdf";
  if (
    mime.startsWith("image/") ||
    ["jpg", "jpeg", "png", "webp", "gif"].includes(extension)
  )
    return "image";
  return "other";
}

export function parseReceiptAttachments(value: unknown): ReceiptAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const attachment = row as Record<string, Json>;
    const id = asText(attachment.id);
    if (!id) return [];
    return [
      {
        id,
        mime_type: asText(attachment.mime_type),
        object_name: asText(attachment.object_name),
        kind: asText(attachment.kind) || null,
        receipt_id: asText(attachment.receipt_id) || null,
        lot_id: asText(attachment.lot_id) || null,
      },
    ];
  });
}

function isReceiptInvoiceCandidate(
  attachment: ReceiptAttachment,
  receiptId: string,
) {
  if (attachment.receipt_id !== receiptId || attachment.lot_id) return false;
  return (
    attachment.kind === "invoice" ||
    attachment.kind === "document" ||
    attachment.kind === null
  );
}

export function resolveLotInvoiceAttachment({
  attachments,
  invoicePhotoId,
  receiptId,
}: {
  attachments: ReceiptAttachment[];
  invoicePhotoId: string | null;
  receiptId: string | null;
}): ReceiptAttachment | null {
  if (invoicePhotoId) {
    const photo = attachments.find(
      (attachment) => attachment.id === invoicePhotoId,
    );
    if (photo) return photo;
    return {
      id: invoicePhotoId,
      mime_type: "image/jpeg",
      object_name: "invoice.jpg",
      kind: "invoice",
      receipt_id: receiptId,
      lot_id: null,
    };
  }
  if (!receiptId) return null;
  const candidates = attachments.filter((attachment) =>
    isReceiptInvoiceCandidate(attachment, receiptId),
  );
  return (
    candidates.find((attachment) => attachment.kind === "invoice") ??
    candidates.find((attachment) => invoiceFileKind(attachment) === "pdf") ??
    candidates[0] ??
    null
  );
}

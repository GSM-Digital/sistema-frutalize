import { receiptPhotoMaxBytes } from "@/lib/inventory/receipt-photo";

export const invoicePhotoMaxEdge = 2400;
export const invoicePhotoJpegQuality = 0.92;

export async function preparePhoto(
  file: File,
  options?: { maxEdge?: number; quality?: number },
) {
  const maxEdge = options?.maxEdge ?? 1920;
  const quality = options?.quality ?? 0.84;
  const source = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(
      1,
      maxEdge / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Não foi possível preparar a foto.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (!blob || blob.size > receiptPhotoMaxBytes)
      throw new Error("A foto ficou muito grande. Escolha outra imagem.");
    return blob;
  } finally {
    URL.revokeObjectURL(source);
  }
}

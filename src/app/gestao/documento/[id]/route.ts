import { NextResponse } from "next/server";
import { getDashboardAccess } from "@/lib/auth";
import { isUuid } from "@/lib/inventory/validation";
import type { Json } from "@/lib/inventory/types";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const access = await getDashboardAccess();
  if (!isUuid(id) || access.status !== "ready")
    return new NextResponse("Acesso negado.", { status: 403 });

  let attachment: Record<string, Json> | undefined;
  if (access.member.role === "admin") {
    const [receiving, finance] = await Promise.all([
      access.supabase.rpc("operations_snapshot", { p_module: "receiving" }),
      access.supabase.rpc("operations_snapshot", { p_module: "finance" }),
    ]);
    const attachments = [
      ...(((receiving.data as { attachments?: Record<string, Json>[] } | null)
        ?.attachments ?? []) as Record<string, Json>[]),
      ...(((finance.data as { attachments?: Record<string, Json>[] } | null)
        ?.attachments ?? []) as Record<string, Json>[]),
    ];
    attachment = attachments.find((row) => row.id === id);
    if (
      (receiving.error && finance.error) ||
      !attachment ||
      typeof attachment.object_name !== "string"
    )
      return new NextResponse("Documento indisponível.", { status: 404 });
  } else {
    const { data, error } = await access.supabase.rpc(
      "inventory_attachment_for_read",
      { p_id: id },
    );
    if (error || !data || typeof data !== "object" || Array.isArray(data))
      return new NextResponse("Documento indisponível.", { status: 404 });
    attachment = data as Record<string, Json>;
    if (typeof attachment.object_name !== "string")
      return new NextResponse("Documento indisponível.", { status: 404 });
  }

  const mimeType = String(attachment.mime_type ?? "");
  const objectName = attachment.object_name;
  const isPdf =
    mimeType === "application/pdf" || objectName.toLowerCase().endsWith(".pdf");
  const isImage = mimeType.startsWith("image/");
  const isInvoicePhoto =
    attachment.kind === "invoice" || objectName.startsWith("invoice/");
  const isQualityPhoto = typeof attachment.lot_id === "string";
  const isInlinePhoto = isQualityPhoto || isInvoicePhoto;
  if (isQualityPhoto && mimeType !== "image/jpeg")
    return new NextResponse("Foto indisponível.", { status: 404 });
  if (isInvoicePhoto && !isImage && !isPdf)
    return new NextResponse("Foto indisponível.", { status: 404 });
  const { data: file, error: downloadError } = await access.supabase.storage
    .from("frutalize-receipts")
    .download(attachment.object_name);
  if (downloadError || !file)
    return new NextResponse("Documento indisponível.", { status: 404 });
  const imageExtension = mimeType === "image/png" ? "png" : "jpg";
  const isInvoiceDocument =
    isInvoicePhoto ||
    attachment.kind === "document" ||
    (!attachment.kind && !attachment.lot_id);
  return new NextResponse(file, {
    headers: {
      "Content-Type": mimeType || (isPdf ? "application/pdf" : "image/jpeg"),
      "Content-Disposition":
        isPdf && isInvoiceDocument
          ? 'inline; filename="nota-fiscal.pdf"'
          : isInlinePhoto && !isPdf
            ? `inline; filename="${
                isInvoicePhoto
                  ? "foto-da-nota-fiscal"
                  : typeof attachment.board_move_id === "string"
                    ? "foto-do-preparo"
                    : "foto-da-conferencia"
              }.${imageExtension}"`
            : 'attachment; filename="documento-frutalize"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

import { NextResponse } from "next/server";
import { getAccess } from "@/lib/auth";
import { isUuid } from "@/lib/inventory/validation";
import type { Json } from "@/lib/inventory/types";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const access = await getAccess();
  if (!isUuid(id) || access.status !== "ready")
    return new NextResponse("Acesso negado.", { status: 403 });
  const { data, error } = await access.supabase.rpc("operations_snapshot", {
    p_module: "receiving",
  });
  const snapshot = data as { attachments?: Record<string, Json>[] };
  const attachment = snapshot?.attachments?.find((row) => row.id === id);
  if (error || !attachment || typeof attachment.object_name !== "string")
    return new NextResponse("Documento indisponível.", { status: 404 });
  const isInvoicePhoto =
    attachment.kind === "invoice" ||
    (typeof attachment.object_name === "string" &&
      attachment.object_name.startsWith("invoice/"));
  const isQualityPhoto = typeof attachment.lot_id === "string";
  const isInlinePhoto = isQualityPhoto || isInvoicePhoto;
  if (isInlinePhoto && attachment.mime_type !== "image/jpeg")
    return new NextResponse("Foto indisponível.", { status: 404 });
  // Serve the private file after fresh authorization.
  const { data: file, error: downloadError } = await access.supabase.storage
    .from("frutalize-receipts")
    .download(attachment.object_name);
  if (downloadError || !file)
    return new NextResponse("Documento indisponível.", { status: 404 });
  return new NextResponse(file, {
    headers: {
      "Content-Type": String(attachment.mime_type),
      "Content-Disposition": isInlinePhoto
        ? `inline; filename="${
            isInvoicePhoto
              ? "foto-da-nota-fiscal"
              : typeof attachment.board_move_id === "string"
                ? "foto-do-preparo"
                : "foto-da-conferencia"
          }.jpg"`
        : 'attachment; filename="documento-frutalize"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

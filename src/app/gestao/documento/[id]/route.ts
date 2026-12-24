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
  const attachment = attachments.find((row) => row.id === id);
  if (
    (receiving.error && finance.error) ||
    !attachment ||
    typeof attachment.object_name !== "string"
  )
    return new NextResponse("Documento indisponível.", { status: 404 });
  const isQualityPhoto = typeof attachment.lot_id === "string";
  if (isQualityPhoto && attachment.mime_type !== "image/jpeg")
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
      "Content-Disposition": isQualityPhoto
        ? `inline; filename="${typeof attachment.board_move_id === "string" ? "foto-do-preparo" : "foto-da-conferencia"}.jpg"`
        : attachment.kind === "invoice" ||
            String(attachment.object_name).startsWith("invoice/")
          ? 'inline; filename="nota-fiscal.jpg"'
          : 'attachment; filename="documento-frutalize"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

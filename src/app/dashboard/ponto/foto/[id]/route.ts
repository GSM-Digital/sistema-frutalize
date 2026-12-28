import { NextResponse } from "next/server";
import { getDashboardAccess } from "@/lib/auth";
import { isUuid } from "@/lib/inventory/validation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const access = await getDashboardAccess();
  if (!isUuid(id) || access.status !== "ready")
    return new NextResponse("Acesso negado.", { status: 403 });
  const { data: entry, error } = await access.supabase
    .from("time_clock_entries")
    .select("photo_url, staff_member_id")
    .eq("id", id)
    .maybeSingle();
  if (error || !entry?.photo_url)
    return new NextResponse("Foto indisponível.", { status: 404 });
  const { data: file, error: downloadError } = await access.supabase.storage
    .from("frutalize-receipts")
    .download(entry.photo_url);
  if (downloadError || !file)
    return new NextResponse("Foto indisponível.", { status: 404 });
  return new NextResponse(file, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Disposition": 'inline; filename="foto-do-ponto.jpg"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

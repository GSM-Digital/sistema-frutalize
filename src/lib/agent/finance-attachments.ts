import { isFinanceAttachment } from "@/lib/attachments";
import type { AgentContext } from "./context";

export { isFinanceAttachment };

function extensionFor(type: string) {
  if (type === "application/pdf") return "pdf";
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return "jpg";
}

export async function storeFinanceAttachments(
  ctx: AgentContext,
  files: File[],
) {
  const stored: { id: string; name: string; mimeType: string }[] = [];
  for (const file of files) {
    if (!isFinanceAttachment(file.type) || file.size < 1) continue;
    const id = crypto.randomUUID();
    const objectName = `finance/${ctx.user.id}/${id}.${extensionFor(file.type)}`;
    const { error: uploadError } = await ctx.supabase.storage
      .from("frutalize-receipts")
      .upload(objectName, file, {
        contentType: file.type,
        upsert: false,
      });
    if (uploadError) continue;
    const { error } = await ctx.supabase.rpc("finance_register_attachment", {
      p_attachment_id: id,
      p_object_name: objectName,
      p_mime_type: file.type,
      p_size_bytes: file.size,
    });
    if (error) continue;
    stored.push({ id, name: file.name, mimeType: file.type });
  }
  return stored;
}

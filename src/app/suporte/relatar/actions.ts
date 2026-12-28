"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  buildErrorReportDescription,
  isSupportSourcePath,
  parseSupportErrorContext,
} from "@/lib/support/error-context";
import {
  reportCategories,
  supportBucket,
  supportImageLimit,
  type SupportReport,
} from "@/lib/support/types";

const formats = {
  "image/png": {
    extension: "png",
    valid: (b: Uint8Array) =>
      [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => b[i] === byte),
  },
  "image/jpeg": {
    extension: "jpg",
    valid: (b: Uint8Array) => b[0] === 255 && b[1] === 216 && b[2] === 255,
  },
  "image/webp": {
    extension: "webp",
    valid: (b: Uint8Array) =>
      Buffer.from(b.subarray(0, 4)).toString() === "RIFF" &&
      Buffer.from(b.subarray(8, 12)).toString() === "WEBP",
  },
};

export async function sendReport(
  _: { error?: string; success?: boolean },
  form: FormData,
): Promise<{ error?: string; success?: boolean }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Entre novamente para enviar o relato." };

  const rawContext = form.get("error_context");
  let parsedContext = null;
  if (typeof rawContext === "string" && rawContext.trim()) {
    try {
      parsedContext = parseSupportErrorContext(JSON.parse(rawContext));
    } catch {
      return {
        error:
          "Não foi possível ler os detalhes do erro. Feche o relato e tente novamente.",
      };
    }
    if (!parsedContext)
      return {
        error:
          "Os detalhes do erro estão incompletos. Feche o relato e tente novamente.",
      };
  }

  const category = (
    parsedContext ? "problem" : String(form.get("category"))
  ) as SupportReport["category"];
  const comment = String(form.get("description") ?? "").trim();
  const description = parsedContext
    ? buildErrorReportDescription(parsedContext, comment)
    : comment;
  if (
    !Object.hasOwn(reportCategories, category) ||
    !description ||
    description.length > 4000
  )
    return {
      error: parsedContext
        ? "O comentário passou do limite de 4000 caracteres."
        : "Escolha um tipo de relato e escreva a descrição.",
    };

  const path = form.get("source_path");
  const sourcePath =
    typeof path === "string" && isSupportSourcePath(path) ? path : null;

  const { data: member } = await supabase
    .from("staff_members")
    .select("display_name, role")
    .eq("user_id", user.id)
    .maybeSingle();

  const errorContext = parsedContext
    ? {
        ...parsedContext,
        path: sourcePath ?? parsedContext.path,
        actor: {
          id: user.id,
          name: member?.display_name ?? parsedContext.actor?.name,
          email: user.email ?? parsedContext.actor?.email,
          role: member?.role ?? parsedContext.actor?.role,
        },
      }
    : null;

  const files = form
    .getAll("images")
    .filter((file): file is File => file instanceof File && file.size > 0);
  if (
    files.length > 5 ||
    files.reduce((total, file) => total + file.size, 0) > supportImageLimit
  )
    return { error: "Anexe até 5 imagens, somando no máximo 3,5 MB." };

  const images = [];
  for (const file of files) {
    const format = Object.hasOwn(formats, file.type)
      ? formats[file.type as keyof typeof formats]
      : undefined;
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (!format || !format.valid(header))
      return { error: "Use imagens PNG, JPG ou WebP." };
    images.push({ file, extension: format.extension });
  }

  const id = crypto.randomUUID();
  const folder = `${user.id}/${id}`;
  const bucket = supabase.storage.from(supportBucket);
  const attachments: string[] = [];
  for (const { file, extension } of images) {
    const name = `${attachments.length + 1}.${extension}`;
    const { error } = await bucket.upload(`${folder}/${name}`, file, {
      contentType: file.type,
      cacheControl: "0",
    });
    if (error) {
      await bucket.remove(
        [...attachments, name].map((item) => `${folder}/${item}`),
      );
      return {
        error:
          "Não foi possível anexar as imagens. Confira o formato e o tamanho e tente novamente.",
      };
    }
    attachments.push(name);
  }
  const { error } = await supabase.from("support_reports").insert({
    id,
    category,
    description,
    attachments,
    source_path: sourcePath,
    error_context: errorContext,
  });
  if (error) {
    if (attachments.length)
      await bucket.remove(attachments.map((name) => `${folder}/${name}`));
    if (error.code === "42501")
      return {
        error:
          "Seu acesso não permite enviar este relato. Entre novamente e tente de novo.",
      };
    return {
      error:
        "Não foi possível confirmar o envio do relato. Tente novamente em instantes.",
    };
  }
  revalidatePath("/dashboard/suporte");
  return { success: true };
}

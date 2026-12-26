"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccess, requireProductionStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { invitePath } from "@/lib/onboarding";
import { registerStaffInvite } from "@/lib/invite-status";
import { parseOperation } from "@/lib/operations/validation";
import { isUuid, ValidationError } from "@/lib/inventory/validation";
import { isValidEmail, normalizeEmail } from "@/lib/formatters";
import type { Json } from "@/lib/inventory/types";

export type OperationState = {
  error?: string;
  success?: string;
  uncertain?: boolean;
  id?: string;
  inviteLink?: string;
};
function failed(error: unknown): OperationState {
  if (error instanceof ValidationError) return { error: error.message };
  if (error && typeof error === "object" && "code" in error) {
    if (error.code === "42501")
      return { error: "Seu acesso não permite esta operação." };
    if (error.code === "P0001" && "message" in error)
      return { error: String(error.message).slice(0, 350) };
    if (
      ["23514", "23502", "23503", "22P02", "22007", "22008"].includes(
        String(error.code),
      )
    )
      return { error: "Confira os valores, datas e vínculos informados." };
    if (error.code === "23505")
      return {
        error:
          "Esta referência já foi registrada. Confira o histórico antes de repetir.",
      };
  }
  return {
    error:
      "A resposta não pôde ser confirmada. Reenvie com os mesmos dados para consultar o resultado sem duplicar a operação.",
    uncertain: true,
  };
}

export async function submitOperation(form: FormData): Promise<OperationState> {
  const { supabase, member } = await requireProductionStaff();
  try {
    const { module, action, commandId, payload } = parseOperation(
      form,
      member.role === "admin",
    );
    if (module === "receiving" && action === "inspect") {
      const { data, error } = await supabase.rpc("operations_snapshot", {
        p_module: "receiving",
      });
      if (error) return failed(error);
      const snapshot = data as {
        templates?: {
          id: string;
          criteria: {
            key: string;
            label: string;
            type: string;
            required: boolean;
          }[];
        }[];
      };
      const template = snapshot.templates?.find(
        (item) => item.id === payload.template_id,
      );
      if (!template)
        throw new ValidationError("Checklist indisponível. Atualize a página.");
      const responses: Record<string, Json> = {};
      for (const criterion of template.criteria) {
        const raw = String(form.get(`response.${criterion.key}`) ?? "").trim();
        if (!raw && !criterion.required) continue;
        if (!raw || raw.length > 1000)
          throw new ValidationError(`Responda: ${criterion.label}`);
        if (criterion.type === "boolean") {
          if (!["true", "false"].includes(raw))
            throw new ValidationError("Resposta inválida.");
          responses[criterion.key] = raw === "true";
        } else if (criterion.type === "number") {
          if (!/^-?\d+(\.\d{1,6})?$/.test(raw.replace(",", ".")))
            throw new ValidationError("Medição inválida.");
          responses[criterion.key] = Number(raw.replace(",", "."));
        } else responses[criterion.key] = raw;
      }
      payload.responses = responses;
    }
    const { data, error } = await supabase.rpc("operations_command", {
      p_command_id: commandId,
      p_module: module,
      p_action: action,
      p_data: payload,
    });
    if (error) return failed(error);
    let note = "Operação registrada no histórico.";
    // Database membership is the immediate enforcement boundary; Auth banning
    // additionally blocks new login/refresh when the server secret is configured.
    if (module === "staff" && ["block", "reactivate"].includes(action)) {
      const provider = createAdminClient();
      if (provider) {
        const { error: authError } = await provider.auth.admin.updateUserById(
          String(payload.user_id),
          { ban_duration: action === "block" ? "876000h" : "none" },
        );
        if (authError)
          note +=
            " O vínculo foi atualizado, mas o provedor de login não confirmou a alteração; confira no Supabase Auth.";
      } else
        note +=
          " O vínculo é verificado em cada operação. O bloqueio adicional no provedor depende da configuração de acesso administrativo ao Auth.";
    }
    revalidatePath("/gestao", "layout");
    revalidatePath("/dashboard", "layout");
    return {
      success: note,
      id:
        typeof data === "object" && data && "id" in data
          ? String(data.id)
          : undefined,
    };
  } catch (error) {
    return failed(error);
  }
}

export async function inviteMember(form: FormData): Promise<OperationState> {
  return provisionMember(form, "email");
}

export async function removeStaffMember(
  form: FormData,
): Promise<OperationState> {
  const access = await getAccess();
  if (access.status !== "ready") return { error: "Acesso não autorizado." };

  const userId = form.get("user_id");
  const confirmationName = form.get("first_name");
  if (!isUuid(userId) || form.get("confirm") !== "on")
    return { error: "Confirme qual usuário deseja excluir." };
  if (
    typeof confirmationName !== "string" ||
    !confirmationName.trim() ||
    confirmationName.length > 120
  )
    return { error: "Digite o primeiro nome da pessoa que deseja excluir." };

  const provider = createAdminClient();
  if (!provider)
    return { error: "A administração do login precisa ser configurada." };

  const { supabase, user } = access;
  const { error } = await supabase.rpc("remove_staff_access", {
    p_user_id: userId,
    p_first_name: confirmationName.trim(),
  });
  if (error) return failed(error);

  // Soft deletion in Auth removes the login but keeps the historical user ID.
  const { error: authError } = await provider.auth.admin.deleteUser(
    userId,
    true,
  );
  revalidatePath("/gestao/staff");
  revalidatePath("/dashboard/gestao/staff");
  revalidatePath("/dashboard/conta", "layout");
  if (authError && authError.code !== "user_not_found")
    return {
      error:
        "O acesso foi removido. Use «Concluir exclusão» para tentar remover o login novamente.",
    };

  if (userId === user.id) {
    await supabase.auth.signOut({ scope: "local" });
    redirect("/login");
  }

  return { success: "Usuário excluído." };
}

export async function createInviteLink(
  form: FormData,
): Promise<OperationState> {
  return provisionMember(form, "link");
}

async function provisionMember(
  form: FormData,
  delivery: "email" | "link",
): Promise<OperationState> {
  const { supabase, member } = await requireProductionStaff();
  const role = String(form.get("role"));
  if (
    !["admin", "manager"].includes(member.role) ||
    !["admin", "manager", "collaborator"].includes(role) ||
    (member.role !== "admin" && role === "admin")
  )
    return { error: "Papel não permitido." };
  const provider = createAdminClient();
  if (!provider)
    return {
      error:
        "O envio de convite precisa ser configurado pelo administrador do sistema.",
    };
  const email = normalizeEmail(String(form.get("email") ?? ""));
  const name = String(form.get("display_name") ?? "").trim();
  const department = form.get("department");
  const jobTitle = form.get("job_title");
  if (
    typeof department !== "string" ||
    !department.trim() ||
    department.trim().length > 80 ||
    typeof jobTitle !== "string" ||
    !jobTitle.trim() ||
    jobTitle.trim().length > 80
  )
    return { error: "Informe a função e o setor com até 80 caracteres cada." };
  const reason = String(form.get("reason") ?? "").trim();
  const command = form.get("command_id");
  if (
    !isUuid(command) ||
    !isValidEmail(email) ||
    name.length < 2 ||
    name.length > 120 ||
    ((member.role !== "admin" || reason.length > 0) && reason.length < 3) ||
    reason.length > 240
  )
    return { error: "Confira nome, e-mail e motivo do convite." };
  const base = process.env.APP_ORIGIN;
  if (!base || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base))
    return {
      error: "O endereço seguro do primeiro acesso precisa ser configurado.",
    };
  const options = {
    redirectTo: `${base}/auth/confirm`,
    data: { display_name: name },
  };
  // An invite link is a one-time credential; return it only to the authorized
  // manager who created it. No password or PIN is created for the new user.
  let userId: string;
  let inviteLink: string | undefined;
  if (delivery === "link") {
    const { data, error } = await provider.auth.admin.generateLink({
      type: "invite",
      email,
      options,
    });
    if (error || !data.user || !data.properties.hashed_token)
      return {
        error: "Não foi possível criar o link. Confira o e-mail informado.",
      };
    userId = data.user.id;
    const url = new URL(invitePath, base);
    url.searchParams.set("token_hash", data.properties.hashed_token);
    inviteLink = url.toString();
  } else {
    const { data, error } = await provider.auth.admin.inviteUserByEmail(
      email,
      options,
    );
    if (error || !data.user)
      return {
        error:
          "O convite não foi confirmado pelo provedor. Confira o usuário no Supabase Auth antes de tentar novamente.",
      };
    userId = data.user.id;
  }
  const { error: linkError } = await supabase.rpc("operations_command", {
    p_command_id: command,
    p_module: "staff",
    p_action: "save",
    p_data: {
      user_id: userId,
      display_name: name,
      role,
      reason,
      department: department.trim(),
      job_title: jobTitle.trim(),
    },
  });
  if (linkError)
    return {
      error:
        "Convite criado, mas o vínculo não foi concluído. Vincule o usuário existente no cadastro de equipe antes de liberar seu acesso.",
      id: userId,
    };
  if (delivery === "link" && inviteLink) {
    const token = new URL(inviteLink).searchParams.get("token_hash");
    if (token) {
      const registered = await registerStaffInvite(userId, token);
      if (registered.error)
        console.warn("[convite] Link criado sem registro local de uso único", {
          userId,
        });
    }
  }
  revalidatePath("/gestao/staff");
  revalidatePath("/dashboard/gestao/staff");
  return {
    success:
      delivery === "email"
        ? "Convite enviado. A pessoa definirá sua senha e PIN no primeiro acesso."
        : "Link criado. Compartilhe-o apenas com a pessoa convidada; ele dá acesso à configuração inicial da conta.",
    inviteLink,
  };
}

export async function uploadReceipt(form: FormData): Promise<OperationState> {
  const { supabase, user, member } = await requireProductionStaff();
  if (member.role !== "admin") return { error: "Acesso não autorizado." };
  const file = form.get("file");
  const receipt = form.get("receipt_id");
  const command = form.get("command_id");
  const reason = String(form.get("reason") ?? "").trim();
  if (
    !(file instanceof File) ||
    !isUuid(receipt) ||
    !isUuid(command) ||
    (reason.length > 0 && reason.length < 3) ||
    reason.length > 240 ||
    file.size < 1 ||
    file.size > 10 * 1024 * 1024
  )
    return {
      error:
        "Selecione um recebimento e um arquivo JPG, PNG ou PDF de até 10 MB.",
    };
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const extension =
    file.type === "image/jpeg" &&
    header[0] === 255 &&
    header[1] === 216 &&
    header[2] === 255
      ? "jpg"
      : file.type === "image/png" &&
          [137, 80, 78, 71, 13, 10, 26, 10].every(
            (value, index) => header[index] === value,
          )
        ? "png"
        : file.type === "application/pdf" &&
            new TextDecoder().decode(header.slice(0, 5)) === "%PDF-"
          ? "pdf"
          : null;
  if (!extension)
    return {
      error: "O conteúdo do arquivo não corresponde a JPG, PNG ou PDF.",
    };
  const object = `${receipt}/${user.id}/${command}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from("frutalize-receipts")
    .upload(object, file, { contentType: file.type, upsert: false });
  if (
    uploadError &&
    !["409", "Duplicate"].includes(String(uploadError.statusCode)) &&
    !uploadError.message.toLowerCase().includes("already exists")
  )
    return failed(uploadError);
  const { error } = await supabase.rpc("operations_command", {
    p_command_id: command,
    p_module: "receiving",
    p_action: "attachment_register",
    p_data: {
      receipt_id: receipt,
      object_name: object,
      mime_type: file.type,
      size_bytes: file.size,
      reason,
    },
  });
  if (error) return failed(error);
  revalidatePath("/gestao/receiving");
  revalidatePath("/dashboard/gestao/receiving");
  return { success: "Documento privado vinculado ao recebimento." };
}

import "server-only";
import { inviteTokenFormatOk } from "@/lib/invite";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

async function inviteClient() {
  return createAdminClient() ?? (await createClient());
}

export async function inspectStaffInvite(token: string) {
  if (!inviteTokenFormatOk(token) || !isSupabaseConfigured()) return false;
  const client = await inviteClient();
  const { data, error } = await client.rpc("inspect_staff_invite", {
    p_token_hash: token,
  });
  if (error) {
    console.warn("[convite] Não foi possível conferir o link", {
      code: error.code,
    });
    return false;
  }
  return data === true;
}

export async function registerStaffInvite(userId: string, token: string) {
  const provider = createAdminClient();
  if (!provider) return { error: "unavailable" as const };
  const { error } = await provider.rpc("register_staff_invite", {
    p_user_id: userId,
    p_token_hash: token,
  });
  return { error: error ? ("failed" as const) : null };
}

export async function acceptStaffInvite(userId: string, token: string) {
  const provider = createAdminClient();
  if (!provider) return;
  const { error } = await provider.rpc("accept_staff_invite", {
    p_user_id: userId,
    p_token_hash: token,
  });
  if (error)
    console.warn("[convite] Não foi possível registrar o aceite do link", {
      code: error.code,
    });
}

export async function completeStaffInvite(userId: string) {
  const provider = createAdminClient();
  if (!provider) return;
  const { error } = await provider.rpc("complete_staff_invite", {
    p_user_id: userId,
  });
  if (error)
    console.warn("[convite] Não foi possível invalidar o link concluído", {
      code: error.code,
    });
}

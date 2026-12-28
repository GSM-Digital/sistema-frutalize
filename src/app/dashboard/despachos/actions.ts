"use server";

import { revalidatePath } from "next/cache";
import { requireReceivingDispatchAccess } from "@/lib/auth";
import type { ActionState } from "@/lib/inventory/types";
import { dispatchInput, ValidationError } from "@/lib/inventory/validation";
import { saveFailureMessage } from "@/lib/errors/user-message";

function failure(error: unknown, data: FormData): ActionState {
  let message = saveFailureMessage(error, "registrar este despacho");
  if (error instanceof ValidationError) message = error.message;
  else if (error && typeof error === "object" && "code" in error) {
    if (error.code === "P0001" && "message" in error)
      message = String(error.message);
    else if (error.code === "42501")
      message =
        "Seu acesso não permite registrar despachos. Entre novamente ou peça ajuda a um administrador.";
    else if (
      ["23514", "23502", "22003", "23503", "22P02"].includes(String(error.code))
    )
      message =
        "Confira os campos, os produtos selecionados e as quantidades informadas.";
  }
  return {
    error: message,
    values: Object.fromEntries(
      [...data.entries()]
        .filter(
          ([key, value]) =>
            typeof value === "string" && !key.startsWith("$ACTION"),
        )
        .map(([key, value]) => [key, String(value)]),
    ),
  };
}

export async function dispatchMerchandise(
  _previous: ActionState,
  data: FormData,
): Promise<ActionState> {
  const { supabase } = await requireReceivingDispatchAccess();
  let dispatchId: string;
  try {
    const { data: id, error } = await supabase.rpc(
      "dispatch_merchandise",
      dispatchInput(data),
    );
    if (error) return failure(error, data);
    dispatchId = id;
  } catch (error) {
    return failure(error, data);
  }
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/despachos/novo");
  revalidatePath("/dashboard/lotes");
  revalidatePath("/dashboard/movimentacoes");
  revalidatePath("/dashboard/financeiro");
  revalidatePath("/dashboard/esteira");
  return {
    success:
      "Despacho registrado, estoque baixado e venda lançada no Financeiro.",
    successId: crypto.randomUUID(),
    dispatchId,
  };
}

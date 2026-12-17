"use server";

import { revalidatePath } from "next/cache";
import { getAccess } from "@/lib/auth";
import { units, type Json, type Unit } from "@/lib/inventory/types";
import {
  dateField,
  decimalField,
  enumField,
  isUuid,
  textField,
  ValidationError,
  uuidField,
} from "@/lib/inventory/validation";
import { stockStageOrder, type StockStage } from "@/lib/inventory/stock-board";

export async function moveStockBoard(
  input: {
    requestId: string;
    lotId: string;
    productionId: string | null;
    from: StockStage;
    to: StockStage;
    expectedQuantity: number | null;
  },
  form?: FormData,
) {
  const access = await getAccess();
  if (access.status !== "ready") return { error: "Acesso não autorizado." };
  if (
    !isUuid(input.lotId) ||
    !isUuid(input.requestId) ||
    (input.productionId !== null && !isUuid(input.productionId)) ||
    !stockStageOrder.includes(input.from) ||
    !stockStageOrder.includes(input.to)
  )
    return { error: "Confira o lote e a etapa de destino." };

  let output: Json = null;
  if (input.to === 5) {
    if (!(form instanceof FormData))
      return { error: "Informe os dados da polpa pronta." };
    try {
      output = {
        variant_id: uuidField(form, "variant_id"),
        location_id: uuidField(form, "location_id"),
        quantity: decimalField(form, "quantity"),
        unit: enumField(form, "unit", Object.keys(units) as Unit[]),
        expires_on: dateField(form, "expires_on"),
        net_weight_kg: decimalField(form, "net_weight_kg", 6, false, true),
        notes: textField(form, "notes", "Observações", 0, 1000),
      };
    } catch (error) {
      return {
        error:
          error instanceof ValidationError
            ? error.message
            : "Confira os dados da polpa pronta.",
      };
    }
  }

  const { error } = await access.supabase.rpc("move_stock_board", {
    p_request_id: input.requestId,
    p_lot_id: input.lotId,
    p_production_id: input.productionId,
    p_from_stage: input.from,
    p_to_stage: input.to,
    p_expected_quantity: input.expectedQuantity,
    p_output: output,
  });
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "Não foi possível movimentar este lote. Confira os dados e tente de novo.",
    };

  revalidatePath("/dashboard", "layout");
  return { error: null };
}

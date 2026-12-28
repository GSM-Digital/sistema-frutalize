"use server";

import { revalidatePath } from "next/cache";
import { getAccess } from "@/lib/auth";
import {
  parseSealerStamp,
  type SealerStamp,
} from "@/lib/inventory/sealer-stamp";
import type { Json } from "@/lib/inventory/types";
import {
  dateField,
  decimalField,
  isUuid,
  nonNegativeIntegerField,
  positiveIntegerField,
  textField,
  ValidationError,
  uuidField,
} from "@/lib/inventory/validation";

function movementResult(
  error: { code: string; message: string } | null,
  stamp: SealerStamp | null = null,
) {
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "Não foi possível movimentar este lote. Confira os dados e tente de novo.",
      stamp: null,
    };
  revalidatePath("/dashboard", "layout");
  return { error: null, stamp };
}

export async function moveProductionCard(
  input: {
    requestId: string;
    cardId: string;
    fromColumn: string;
    toColumn: string | null;
    expectedQuantity: number | null;
  },
  form?: FormData,
) {
  const access = await getAccess();
  if (access.status !== "ready")
    return {
      error:
        "Seu acesso não permite movimentar lotes na esteira. Entre novamente como administrador.",
      stamp: null,
    };
  if (
    !isUuid(input.requestId) ||
    !isUuid(input.cardId) ||
    !isUuid(input.fromColumn) ||
    (input.toColumn !== null && !isUuid(input.toColumn))
  )
    return { error: "Confira o lote e a coluna de destino.", stamp: null };

  let output: Json = null;
  if (form?.has("prepared_weight_kg")) {
    try {
      const prepared = decimalField(form, "prepared_weight_kg", 6);
      const photoIds = String(form.get("photo_ids") ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      if (
        prepared === null ||
        photoIds.length < 1 ||
        photoIds.length > 10 ||
        !photoIds.every(isUuid) ||
        new Set(photoIds).size !== photoIds.length
      )
        throw new ValidationError(
          "Informe o peso da balança e a foto do preparo concluído.",
        );
      input.expectedQuantity = null;
      output = {
        prepared_weight_kg: prepared,
        photo_ids: photoIds,
      };
    } catch (error) {
      return {
        error:
          error instanceof ValidationError
            ? error.message
            : "Confira o peso e a foto do preparo concluído.",
        stamp: null,
      };
    }
  } else if (form?.has("move_quantity")) {
    try {
      const amount = decimalField(form, "move_quantity");
      if (amount === null || amount > 999999999)
        throw new ValidationError("Informe uma quantidade válida.");
      input.expectedQuantity = amount;
    } catch (error) {
      return {
        error:
          error instanceof ValidationError
            ? error.message
            : "Confira a quantidade a enviar.",
        stamp: null,
      };
    }
  }
  if (form?.has("variant_id")) {
    try {
      output = {
        variant_id: uuidField(form, "variant_id"),
        location_id: uuidField(form, "location_id"),
        quantity_mode: "packages",
        quantity: positiveIntegerField(
          form,
          "quantity",
          "Pacotes produzidos",
          999999999,
        ),
        expires_on: dateField(form, "expires_on", true),
        notes: textField(form, "notes", "Observações", 0, 1000),
        discarded_packaging: nonNegativeIntegerField(
          form,
          "discarded_packaging",
          "Embalagens descartadas (desperdício)",
          999999999,
        ),
        bundle_packaging_quantity: nonNegativeIntegerField(
          form,
          "bundle_packaging_quantity",
          "Pacotes com 10 unidades de 100g",
          999999999,
        ),
        discarded_bundle_packaging: nonNegativeIntegerField(
          form,
          "discarded_bundle_packaging",
          "Pacotes de 10 unidades descartados",
          999999999,
        ),
      };
    } catch (error) {
      return {
        error:
          error instanceof ValidationError
            ? error.message
            : "Confira os dados da polpa pronta.",
        stamp: null,
      };
    }
  }

  const { data, error } = await access.supabase.rpc(
    "move_production_board_card",
    {
      p_request_id: input.requestId,
      p_card_id: input.cardId,
      p_from_column: input.fromColumn,
      p_to_column: input.toColumn,
      p_expected_quantity: input.expectedQuantity,
      p_output: output,
    },
  );
  return movementResult(error, parseSealerStamp(data));
}

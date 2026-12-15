import { z } from "zod";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD.");
export const unitSchema = z.enum(["kg", "g", "l", "un", "pct", "cx"]);

/** Item compatível com private.receive_delivery. */
export const deliveryItemSchema = z
  .object({
    variant_id: uuid.describe(
      "UUID interno da variante encontrado pela busca no catálogo.",
    ),
    location_id: uuid.describe(
      "UUID interno encontrado pelo nome do local de estoque.",
    ),
    quantity: z.number().positive().max(999999999),
    unit: unitSchema,
    net_weight_kg: z.number().positive().max(999999999).optional(),
    total_cost: z
      .number()
      .min(0)
      .max(999999999)
      .describe("Preço total do item em reais."),
    expires_on: isoDate
      .optional()
      .describe(
        "Validade convertida para AAAA-MM-DD. Omita quando não se aplica.",
      ),
    expiry_source: z
      .enum(["supplier", "internal", "not_applicable"])
      .describe(
        "Mapeamento interno: do fornecedor = supplier, definida pela Frutalize = internal, não se aplica = not_applicable.",
      ),
    manufactured_on: isoDate.optional(),
    supplier_lot: z.string().max(80).optional(),
    inspection_notes: z
      .string()
      .trim()
      .min(3)
      .max(1000)
      .describe("Conferência informada pelo usuário. Nunca invente."),
  })
  .refine(
    (item) =>
      item.expires_on
        ? item.expiry_source !== "not_applicable"
        : item.expiry_source === "not_applicable",
    {
      message: "Validade e origem da validade incoerentes.",
    },
  )
  .refine(
    (item) =>
      !["un", "pct", "cx"].includes(item.unit) ||
      Number.isInteger(item.quantity),
    {
      message: "Unidades un, pct e cx exigem quantidade inteira.",
    },
  )
  .refine(
    (item) => Math.round(item.total_cost * 100) === item.total_cost * 100,
    {
      message: "Preço com no máximo 2 casas decimais.",
    },
  );

export const receiveDeliverySchema = z.object({
  supplier_id: uuid.describe(
    "UUID interno encontrado pelo nome do fornecedor.",
  ),
  reference: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .describe("Nota fiscal ou referência da entrega."),
  received_at: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe("Data e hora do recebimento; padrão: agora."),
  items: z.array(deliveryItemSchema).min(1).max(50),
});
export type ReceiveDeliveryInput = z.infer<typeof receiveDeliverySchema>;

/** Converte para o JSON exato aceito por receive_delivery. */
export function toDeliveryPayload(
  input: ReceiveDeliveryInput,
  now = new Date(),
) {
  return {
    supplier_id: input.supplier_id,
    reference: input.reference,
    received_at:
      input.received_at ?? new Date(now.getTime() - 1000).toISOString(),
    items: input.items.map((item) => ({
      variant_id: item.variant_id,
      location_id: item.location_id,
      quantity: item.quantity,
      unit: item.unit,
      net_weight_kg: item.net_weight_kg ?? "",
      total_cost: item.total_cost,
      expires_on: item.expires_on ?? "",
      expiry_source: item.expiry_source,
      manufactured_on: item.manufactured_on ?? "",
      supplier_lot: item.supplier_lot ?? "",
      inspection_notes: item.inspection_notes,
    })),
  };
}

export const externalDispatchReasons = [
  "Devolução ao fornecedor",
  "Doação",
  "Uso interno",
  "Outra saída",
] as const;

export const moveStockSchema = z
  .object({
    lot_id: uuid,
    kind: z.enum(["loss", "external_dispatch"]),
    quantity: z.number().positive().max(999999999),
    reason: z
      .enum(externalDispatchReasons)
      .optional()
      .describe(
        "Obrigatório em saída externa. Em perda o sistema classifica sozinho.",
      ),
  })
  .refine((input) => input.kind === "loss" || Boolean(input.reason), {
    message: "Saída externa exige um destino válido.",
  });
export type MoveStockInput = z.infer<typeof moveStockSchema>;

export const saveCatalogSchema = z.object({
  entity: z.enum([
    "suppliers",
    "locations",
    "categories",
    "products",
    "variants",
  ]),
  id: uuid.optional().describe("Informe para editar um cadastro existente."),
  values: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()]),
    )
    .describe("Campos do cadastro, ex.: { name: 'Sítio X' }."),
  reason: z.string().trim().min(3).max(240),
});
export type SaveCatalogInput = z.infer<typeof saveCatalogSchema>;

export const preparationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    lotId: uuid,
    quantity: z.number().positive(),
  }),
  z.object({
    action: z.literal("finish"),
    batchId: uuid,
    processedQuantity: z.number().positive(),
    bucketCount: z.number().int().min(1).max(40),
    destination: z.enum(["freezer", "pulping"]),
    locationId: uuid,
    weightsKg: z.array(z.number().positive()).nullable().default(null),
  }),
]);
export type PreparationInput = z.infer<typeof preparationSchema>;

/** Garante que nenhum PIN chegue à proposta, mesmo que o modelo tente. */
export function containsPin(value: unknown): boolean {
  return /"pin"\s*:/i.test(JSON.stringify(value ?? null));
}

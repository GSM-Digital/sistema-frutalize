import type { Json } from "@/lib/inventory/types";
import type { AgentActionOutcome, AgentActionTool } from "../database-types";
import { toolError, type AgentContext } from "../context";
import {
  cnpjChars,
  formatPhone,
  isValidCnpj,
  isValidPhone,
} from "@/lib/formatters";
import {
  containsPin,
  toDeliveryPayload,
  type MoveStockInput,
  type PreparationInput,
  type ReceiveDeliveryInput,
  type SaveCatalogInput,
} from "./schemas";

export type WriteMode = { requireConfirmation: boolean };

export type WriteOutcome = {
  ok: boolean;
  /** pending = aguardando clique/PIN na UI; confirmed = executado. */
  status: AgentActionOutcome["status"];
  action_id?: string;
  request_id?: string;
  result?: Json;
  error?: string;
  /** Cartão para a UI, com nomes legíveis. */
  card: {
    title: string;
    lines: { label: string; value: string }[];
    needsPin: boolean;
  };
};

async function names(
  ctx: AgentContext,
  table: "suppliers" | "storage_locations",
  ids: string[],
) {
  if (ids.length === 0) return new Map<string, string>();
  const { data } = await ctx.supabase
    .from(table)
    .select("id,name")
    .in("id", ids);
  return new Map(
    ((data ?? []) as { id: string; name: string }[]).map((row) => [
      row.id,
      row.name,
    ]),
  );
}

async function variantNames(ctx: AgentContext, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const { data } = await ctx.supabase
    .from("inventory_variants")
    .select("id,product_name,name,is_default")
    .in("id", ids);
  return new Map(
    (
      (data ?? []) as {
        id: string;
        product_name: string;
        name: string;
        is_default: boolean;
      }[]
    ).map((row) => [
      row.id,
      row.is_default ? row.product_name : `${row.product_name} ${row.name}`,
    ]),
  );
}

async function lotLabel(ctx: AgentContext, lotId: string) {
  const { data } = await ctx.supabase
    .from("inventory_lots")
    .select("code,sealer_lot_code,product_name,quantity,unit,location_name")
    .eq("id", lotId)
    .maybeSingle();
  const row = data as {
    code: string;
    sealer_lot_code: string | null;
    product_name: string;
    quantity: number;
    unit: string;
    location_name: string;
  } | null;
  const lot = row?.sealer_lot_code ? `L ${row.sealer_lot_code}` : null;
  return row
    ? `${lot ? `${lot} · ` : ""}${row.product_name} · saldo ${row.quantity} ${row.unit} · ${row.location_name}`
    : lotId;
}

const money = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    value,
  );

/** Grava em agent_actions e executa (modo livre) ou deixa pendente (modo confirmação). */
async function submit(
  ctx: AgentContext,
  mode: WriteMode,
  tool: AgentActionTool,
  args: Record<string, unknown>,
  card: WriteOutcome["card"],
): Promise<WriteOutcome> {
  if (containsPin(args))
    return {
      ok: false,
      status: "failed",
      error: "PIN nunca é aceito na conversa.",
      card,
    };
  const summary = { title: card.title, lines: card.lines } as unknown as Json;
  const direct = !mode.requireConfirmation && !card.needsPin;
  const { data, error } = await ctx.supabase.rpc(
    direct ? "agent_execute_action" : "agent_propose_action",
    {
      p_session_id: ctx.sessionId,
      p_tool: tool,
      p_args: args as unknown as Json,
      p_summary: summary,
    },
  );
  if (error) return { ...toolError(error), status: "failed", card };
  const row = (data ?? {}) as {
    id?: string;
    request_id?: string;
    ok?: boolean;
    status?: AgentActionOutcome["status"];
    result?: Json;
    error?: string;
  };
  if (direct)
    return {
      ok: Boolean(row.ok),
      status: row.status ?? "failed",
      action_id: row.id,
      request_id: row.request_id,
      result: row.result,
      error: row.error,
      card,
    };
  return {
    ok: true,
    status: "pending",
    action_id: row.id,
    request_id: row.request_id,
    card,
  };
}

export async function receberMercadoria(
  ctx: AgentContext,
  mode: WriteMode,
  input: ReceiveDeliveryInput,
) {
  const payload = toDeliveryPayload(input);
  const [suppliers, locations, variants] = await Promise.all([
    names(ctx, "suppliers", [input.supplier_id]),
    names(
      ctx,
      "storage_locations",
      input.items.map((item) => item.location_id),
    ),
    variantNames(
      ctx,
      input.items.map((item) => item.variant_id),
    ),
  ]);
  const total = input.items.reduce((sum, item) => sum + item.total_cost, 0);
  const lines = [
    {
      label: "Fornecedor",
      value: suppliers.get(input.supplier_id) ?? "Fornecedor não identificado",
    },
    { label: "Referência", value: input.reference },
    ...input.items.map((item, index) => ({
      label: `Item ${index + 1}`,
      value: [
        variants.get(item.variant_id) ?? "Produto não identificado",
        `${item.quantity} ${item.unit}`,
        item.net_weight_kg ? `${item.net_weight_kg} kg líquidos` : null,
        money(item.total_cost),
        `custo ${money(item.total_cost / item.quantity)}/${item.unit}`,
        item.expires_on ? `validade ${item.expires_on}` : "sem validade",
        locations.get(item.location_id) ?? "Local não identificado",
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    { label: "Total", value: money(total) },
  ];
  return submit(ctx, mode, "receive_delivery", payload, {
    title: "Recebimento de mercadoria",
    lines,
    needsPin: false,
  });
}

export async function movimentarEstoque(
  ctx: AgentContext,
  mode: WriteMode,
  input: MoveStockInput,
) {
  const label = await lotLabel(ctx, input.lot_id);
  const args = {
    lot_id: input.lot_id,
    kind: input.kind,
    quantity: input.quantity,
    reason: input.kind === "loss" ? "Perda operacional" : input.reason,
    operated_at: new Date(Date.now() - 1000).toISOString(),
  };
  return submit(ctx, mode, "move_stock", args, {
    title: input.kind === "loss" ? "Perda / descarte" : "Saída externa",
    lines: [
      { label: "Lote", value: label },
      { label: "Quantidade", value: String(input.quantity) },
      ...(input.reason ? [{ label: "Destino", value: input.reason }] : []),
    ],
    needsPin: false,
  });
}

function normalizedCatalogValues(input: SaveCatalogInput) {
  if (input.entity !== "suppliers") return input.values;
  const values = { ...input.values };
  if (typeof values.cnpj === "string") {
    const cnpj = cnpjChars(values.cnpj);
    if (cnpj && !isValidCnpj(cnpj))
      throw new Error("Confira o CNPJ informado.");
    values.cnpj = cnpj;
  }
  if (typeof values.phone === "string") {
    const phone = values.phone.trim();
    if (phone && !isValidPhone(phone))
      throw new Error("Informe um telefone válido com DDD.");
    values.phone = phone ? formatPhone(phone) : "";
  }
  return values;
}

export async function salvarCatalogo(
  ctx: AgentContext,
  mode: WriteMode,
  input: SaveCatalogInput,
) {
  let values: SaveCatalogInput["values"];
  try {
    values = normalizedCatalogValues(input);
  } catch (error) {
    return {
      ok: false,
      status: "failed" as const,
      error: error instanceof Error ? error.message : "Cadastro inválido.",
      card: {
        title: "Cadastro inválido",
        lines: [],
        needsPin: false,
      },
    };
  }
  if (
    ctx.member.role === "manager" &&
    !["products", "variants", "suppliers", "customers"].includes(input.entity)
  ) {
    return {
      ok: false,
      status: "failed" as const,
      error:
        "Seu acesso permite cadastrar itens, produtos, embalagens, fornecedores e clientes.",
      card: {
        title: "Cadastro não permitido",
        lines: [],
        needsPin: false,
      },
    };
  }
  return submit(
    ctx,
    mode,
    "save_catalog",
    {
      entity: input.entity,
      id: input.id ?? "",
      values,
      reason: input.reason,
    },
    {
      title: input.id ? "Alteração de cadastro" : "Novo cadastro",
      lines: [
        { label: "Tipo", value: input.entity },
        ...Object.entries(values).map(([key, value]) => ({
          label: key,
          value: String(value),
        })),
        { label: "Motivo", value: input.reason },
      ],
      needsPin: false,
    },
  );
}

export async function prepararFruta(
  ctx: AgentContext,
  mode: WriteMode,
  input: PreparationInput,
) {
  if (input.action === "start") {
    const label = await lotLabel(ctx, input.lotId);
    return submit(
      ctx,
      mode,
      "preparation_start",
      { lotId: input.lotId, quantity: input.quantity },
      {
        title: "Iniciar preparo",
        lines: [
          { label: "Lote", value: label },
          { label: "Quantidade", value: String(input.quantity) },
          {
            label: "PIN",
            value: "Digitado pelo operador na tela de confirmação",
          },
        ],
        needsPin: true,
      },
    );
  }
  const locations = await names(ctx, "storage_locations", [input.locationId]);
  return submit(
    ctx,
    mode,
    "preparation_finish",
    {
      batchId: input.batchId,
      processedQuantity: input.processedQuantity,
      bucketCount: input.bucketCount,
      destination: input.destination,
      locationId: input.locationId,
      weightsKg: input.weightsKg,
    },
    {
      title: "Concluir preparo",
      lines: [
        { label: "Preparo", value: input.batchId },
        {
          label: "Quantidade preparada",
          value: String(input.processedQuantity),
        },
        { label: "Baldes", value: String(input.bucketCount) },
        {
          label: "Destino",
          value:
            input.destination === "freezer"
              ? "Congelador"
              : "Aguardar despolpa",
        },
        {
          label: "Local",
          value: locations.get(input.locationId) ?? input.locationId,
        },
        {
          label: "PIN",
          value: "Digitado pelo operador na tela de confirmação",
        },
      ],
      needsPin: true,
    },
  );
}

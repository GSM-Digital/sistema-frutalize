import { formatCnpj } from "@/lib/formatters";
import { displayLotCode, visibleCatalogSku } from "@/lib/inventory/lot-display";
import { AGENT_MAX_ROWS } from "../config";
import { toolError, type AgentContext, type ToolResult } from "../context";

const limit = (value: number | undefined) =>
  Math.min(Math.max(Math.trunc(value ?? AGENT_MAX_ROWS), 1), AGENT_MAX_ROWS);

function today() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
}

/** Escapa curingas do ILIKE para a busca nunca virar padrão arbitrário. */
export function likeTerm(term: string) {
  return `%${term
    .trim()
    .slice(0, 60)
    .replace(/[\\%_,()]/g, " ")}%`;
}

const lotColumns =
  "id,code,sealer_lot_code,product_name,variant_name,is_default,location_name,supplier_name,quantity,unit,remaining_weight_kg,unit_cost,expires_on,origin";

type LotRow = {
  id: string;
  code: string;
  sealer_lot_code: string | null;
  product_name: string;
  variant_name: string;
  is_default: boolean;
  location_name: string;
  supplier_name: string;
  quantity: number;
  unit: string;
  remaining_weight_kg: number | null;
  unit_cost: number;
  expires_on: string | null;
  origin: string;
};

function compactLot(row: LotRow) {
  return {
    lote_id: row.id,
    lote: displayLotCode(row.sealer_lot_code) ?? row.product_name,
    produto: row.is_default
      ? row.product_name
      : `${row.product_name} ${row.variant_name}`,
    local: row.location_name,
    fornecedor: row.supplier_name,
    saldo: Number(row.quantity),
    unidade: row.unit,
    peso_restante_kg:
      row.remaining_weight_kg === null ? null : Number(row.remaining_weight_kg),
    custo_unitario: Number(row.unit_cost),
    validade: row.expires_on,
    origem: row.origin,
  };
}

export async function consultarSaldosEstoque(
  ctx: AgentContext,
  input: { produto?: string; local?: string; limite?: number },
): Promise<
  ToolResult<{
    total_lotes: number;
    lotes: ReturnType<typeof compactLot>[];
    truncado: boolean;
  }>
> {
  let query = ctx.supabase
    .from("inventory_lots")
    .select(lotColumns, { count: "exact" })
    .gt("quantity", 0)
    .order("expires_on", { ascending: true, nullsFirst: false })
    .limit(limit(input.limite));
  if (input.produto)
    query = query.ilike("search_text", likeTerm(input.produto));
  if (input.local) query = query.ilike("location_name", likeTerm(input.local));
  const { data, error, count } = await query;
  if (error) return toolError(error);
  const rows = (data ?? []) as unknown as LotRow[];
  return {
    ok: true,
    data: {
      total_lotes: count ?? rows.length,
      lotes: rows.map(compactLot),
      truncado: (count ?? 0) > rows.length,
    },
  };
}

export async function consultarLotesAVencer(
  ctx: AgentContext,
  input: { dias: number; limite?: number },
): Promise<
  ToolResult<{
    ate: string;
    lotes: ReturnType<typeof compactLot>[];
    vencidos: number;
  }>
> {
  const days = Math.min(Math.max(Math.trunc(input.dias), 0), 365);
  const start = today();
  const end = new Date(`${start}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + days);
  const until = end.toISOString().slice(0, 10);
  const [upcoming, expired] = await Promise.all([
    ctx.supabase
      .from("inventory_lots")
      .select(lotColumns)
      .gt("quantity", 0)
      .gte("expires_on", start)
      .lte("expires_on", until)
      .order("expires_on", { ascending: true })
      .limit(limit(input.limite)),
    ctx.supabase
      .from("inventory_lots")
      .select("id", { count: "exact", head: true })
      .gt("quantity", 0)
      .lt("expires_on", start),
  ]);
  if (upcoming.error) return toolError(upcoming.error);
  return {
    ok: true,
    data: {
      ate: until,
      lotes: ((upcoming.data ?? []) as unknown as LotRow[]).map(compactLot),
      vencidos: expired.count ?? 0,
    },
  };
}

type SnapshotBatch = {
  id: string;
  code: string;
  status: string;
  productName: string;
  sourceCode: string;
  sourceSealerLotCode?: string | null;
  inputQuantity: number;
  inputUnit: string;
  processedQuantity: number | null;
  bucketCount: number | null;
  startedAt: string;
  workers?: { name: string; endedAt: string | null }[];
};

export async function consultarStatusProducaoPreparo(
  ctx: AgentContext,
  input: { incluir_concluidos?: boolean },
) {
  const [prep, runs] = await Promise.all([
    ctx.supabase.rpc("preparation_snapshot"),
    ctx.member.role === "admin"
      ? ctx.supabase
          .from("inventory_production_runs")
          .select(
            "id,code,sealer_lot_code,status,started_at,completed_at,input_summary,output_product_name,output_quantity,output_unit",
          )
          .order("started_at", { ascending: false })
          .limit(AGENT_MAX_ROWS)
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (prep.error) return toolError(prep.error);
  const snapshot = (prep.data ?? {}) as { batches?: SnapshotBatch[] };
  const batches = (snapshot.batches ?? [])
    .filter((batch) => input.incluir_concluidos || batch.status === "active")
    .slice(0, AGENT_MAX_ROWS)
    .map((batch) => ({
      preparo_id: batch.id,
      codigo: displayLotCode(batch.sourceSealerLotCode) ?? batch.productName,
      status: batch.status,
      fruta: batch.productName,
      lote_origem:
        displayLotCode(batch.sourceSealerLotCode) ?? batch.productName,
      entrada: `${batch.inputQuantity} ${batch.inputUnit}`,
      preparado: batch.processedQuantity,
      baldes: batch.bucketCount,
      inicio: batch.startedAt,
      pessoas_ativas: (batch.workers ?? [])
        .filter((worker) => !worker.endedAt)
        .map((worker) => worker.name),
    }));
  return {
    ok: true as const,
    data: {
      preparos: batches,
      ordens_producao: runs.error
        ? []
        : (
            (runs.data ?? []) as {
              id: string;
              sealer_lot_code?: string | null;
              status: string;
              started_at: string;
              completed_at: string | null;
              input_summary: string;
              output_product_name: string | null;
              output_quantity: number | null;
              output_unit: string | null;
            }[]
          ).map((run) => ({
            ordem_id: run.id,
            lote: displayLotCode(run.sealer_lot_code),
            produto: run.output_product_name ?? run.input_summary,
            status: run.status,
            inicio: run.started_at,
            conclusao: run.completed_at,
            quantidade: run.output_quantity,
            unidade: run.output_unit,
          })),
      observacao:
        ctx.member.role === "admin"
          ? undefined
          : "Ordens de produção detalhadas são visíveis só para administradores.",
    },
  };
}

export async function buscarFornecedoresECatalogo(
  ctx: AgentContext,
  input: {
    termo?: string;
    tipo: "fornecedores" | "itens" | "locais" | "todos";
  },
) {
  const want = (kind: string) => input.tipo === "todos" || input.tipo === kind;
  const term = input.termo?.trim() ? likeTerm(input.termo) : null;
  const activeLocations = ctx.supabase
    .from("storage_locations")
    .select("id,name")
    .eq("active", true);
  const [suppliers, variants, locations] = await Promise.all([
    want("fornecedores")
      ? (term
          ? ctx.supabase
              .from("suppliers")
              .select("id,name,cnpj")
              .eq("active", true)
              .ilike("name", term)
          : ctx.supabase
              .from("suppliers")
              .select("id,name,cnpj")
              .eq("active", true)
        ).limit(AGENT_MAX_ROWS)
      : Promise.resolve({ data: [], error: null }),
    want("itens")
      ? (term
          ? ctx.supabase
              .from("inventory_variants")
              .select(
                "id,product_name,name,is_default,sku,category_name,requires_expiry,default_purchase_unit",
              )
              .eq("active", true)
              .ilike("search_text", term)
          : ctx.supabase
              .from("inventory_variants")
              .select(
                "id,product_name,name,is_default,sku,category_name,requires_expiry,default_purchase_unit",
              )
              .eq("active", true)
        ).limit(AGENT_MAX_ROWS)
      : Promise.resolve({ data: [], error: null }),
    want("locais")
      ? (input.tipo === "locais" && term
          ? activeLocations.ilike("name", term)
          : activeLocations
        ).limit(AGENT_MAX_ROWS)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const failure = suppliers.error ?? variants.error ?? locations.error;
  if (failure) return toolError(failure);
  type VariantRow = {
    id: string;
    product_name: string;
    name: string;
    is_default: boolean;
    sku: string;
    category_name: string;
    requires_expiry: boolean;
    default_purchase_unit: string | null;
  };
  return {
    ok: true as const,
    data: {
      fornecedores: (
        (suppliers.data ?? []) as { id: string; name: string; cnpj: string }[]
      ).map((row) => ({
        ...row,
        cnpj: row.cnpj ? formatCnpj(row.cnpj) : "",
      })),
      itens: ((variants.data ?? []) as unknown as VariantRow[]).map((row) => ({
        variant_id: row.id,
        nome: row.is_default
          ? row.product_name
          : `${row.product_name} ${row.name}`,
        categoria: row.category_name,
        sku: visibleCatalogSku(row.sku),
        exige_validade: row.requires_expiry,
        unidade_compra_padrao: row.default_purchase_unit,
      })),
      locais: locations.data ?? [],
    },
  };
}

export async function consultarVisaoGeral(ctx: AgentContext) {
  const { data, error } = await ctx.supabase.rpc("inventory_overview");
  if (error) return toolError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    ok: true as const,
    data: {
      produtos_ativos: Number(row?.products_count ?? 0),
      lotes_com_saldo: Number(row?.lots_count ?? 0),
      vencendo_em_30_dias: Number(row?.expiring_count ?? 0),
      vencidos_com_saldo: Number(row?.expired_count ?? 0),
    },
  };
}

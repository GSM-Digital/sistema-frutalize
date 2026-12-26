"use server";

import { revalidatePath } from "next/cache";
import { getAccess } from "@/lib/auth";
import { parseMoney } from "@/lib/formatters";
import {
  isUuid,
  ValidationError,
  businessDate,
} from "@/lib/inventory/validation";
import type { Json } from "@/lib/inventory/types";
import {
  defaultFinanceAccountId,
  snapshotRows,
  type FinanceSnapshot,
} from "@/lib/finance/statement";
import {
  DEFAULT_TARGET_MARGIN_PCT,
  MAX_TARGET_MARGIN_PCT,
  MIN_TARGET_MARGIN_PCT,
  isExpenseCategory,
  marginFromSalePrice,
  parseTargetMarginPct,
  suggestedSalePrice,
} from "@/lib/finance/pricing";

export type FinanceActionState = {
  error?: string;
  success?: string;
};

function failed(error: unknown): FinanceActionState {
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
  }
  return {
    error:
      "A resposta não pôde ser confirmada. Atualize a página e tente de novo.",
  };
}

async function requireFinanceAccess() {
  const access = await getAccess();
  if (access.status !== "ready")
    throw new ValidationError("Acesso não autorizado.");
  return access;
}

async function financeSnapshot(
  supabase: Awaited<ReturnType<typeof requireFinanceAccess>>["supabase"],
) {
  const { data, error } = await supabase.rpc("operations_snapshot", {
    p_module: "finance",
  });
  if (error || !data)
    throw new ValidationError("Não foi possível consultar o financeiro.");
  return data as FinanceSnapshot;
}

async function command(
  supabase: Awaited<ReturnType<typeof requireFinanceAccess>>["supabase"],
  commandId: string,
  action: string,
  payload: Record<string, Json>,
) {
  if (!isUuid(commandId))
    throw new ValidationError(
      "Identificação da operação inválida. Atualize a página.",
    );
  const { data, error } = await supabase.rpc("operations_command", {
    p_command_id: commandId,
    p_module: "finance",
    p_action: action,
    p_data: payload,
  });
  if (error) throw error;
  return data as { id?: string } | null;
}

async function ensureAccount(
  supabase: Awaited<ReturnType<typeof requireFinanceAccess>>["supabase"],
  snapshot: FinanceSnapshot,
  commandId: string,
) {
  const existing = defaultFinanceAccountId(snapshot);
  if (existing) return existing;
  const created = await command(supabase, commandId, "account_create", {
    name: "Caixa",
    kind: "cash",
  });
  const id = created?.id ? String(created.id) : "";
  if (!id) throw new ValidationError("Não foi possível abrir a conta Caixa.");
  return id;
}

function refreshFinance() {
  revalidatePath("/dashboard/financeiro");
  revalidatePath("/dashboard/gestao/finance");
  revalidatePath("/gestao/finance");
  revalidatePath("/dashboard", "layout");
}

function moneyField(form: FormData, key: string) {
  const amount = parseMoney(String(form.get(key) ?? ""));
  if (amount === null || amount <= 0)
    throw new ValidationError("Informe um valor válido.");
  return amount.toFixed(2);
}

function dateField(form: FormData, key: string, label: string) {
  const value = String(form.get(key) ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new ValidationError(`Informe ${label}.`);
  return value;
}

export async function settleFinanceEntry(
  form: FormData,
): Promise<FinanceActionState> {
  try {
    const access = await requireFinanceAccess();
    const today = businessDate();
    const paidOn = dateField(form, "paid_on", "a data do pagamento");
    if (paidOn > today)
      throw new ValidationError(
        "A data do pagamento não pode estar no futuro.",
      );
    const snapshot = await financeSnapshot(access.supabase);
    const accountId = await ensureAccount(
      access.supabase,
      snapshot,
      String(form.get("account_command_id") ?? ""),
    );
    const titleId = String(form.get("title_id") ?? "");
    const orderId = String(form.get("order_id") ?? "");
    let settleTitleId = titleId;

    if (!settleTitleId && orderId) {
      if (!isUuid(orderId))
        throw new ValidationError("Venda inválida. Atualize a página.");
      const commercial = await access.supabase.rpc("operations_snapshot", {
        p_module: "commercial",
      });
      if (commercial.error || !commercial.data)
        throw new ValidationError("Não foi possível consultar a venda.");
      const commercialSnapshot = commercial.data as FinanceSnapshot;
      const order = snapshotRows(commercialSnapshot, "orders").find(
        (row) => String(row.id) === orderId,
      );
      if (!order || order.status === "cancelled")
        throw new ValidationError("Venda indisponível.");
      const amount = snapshotRows(commercialSnapshot, "lines")
        .filter((line) => String(line.order_id) === orderId)
        .reduce(
          (sum, line) =>
            sum + Number(line.quantity ?? 0) * Number(line.unit_price ?? 0),
          0,
        );
      if (!(amount > 0))
        throw new ValidationError("A venda não tem valor para receber.");
      const customer = snapshotRows(commercialSnapshot, "customers").find(
        (row) => String(row.id) === String(order.customer_id),
      );
      const created = await command(
        access.supabase,
        String(form.get("title_command_id") ?? ""),
        "title_create",
        {
          kind: "receivable",
          description: customer?.name
            ? `Venda · ${String(customer.name)}`
            : "Venda realizada",
          amount: amount.toFixed(2),
          competence_on: paidOn,
          due_on: paidOn,
          source_type: "order",
          source_id: orderId,
        },
      );
      settleTitleId = created?.id ? String(created.id) : "";
    }

    if (!isUuid(settleTitleId))
      throw new ValidationError("Lançamento inválido. Atualize a página.");
    const title = snapshotRows(snapshot, "titles").find(
      (row) => String(row.id) === settleTitleId,
    );
    const remaining = Number(
      title?.remaining_amount ?? title?.outstanding_amount ?? Number.NaN,
    );
    const amount =
      Number.isFinite(remaining) && remaining > 0
        ? remaining.toFixed(2)
        : moneyField(form, "amount");
    await command(
      access.supabase,
      String(form.get("command_id") ?? ""),
      "settle",
      {
        title_id: settleTitleId,
        account_id: accountId,
        amount,
        paid_on: paidOn,
      },
    );
    refreshFinance();
    return { success: "Baixa registrada no extrato." };
  } catch (error) {
    return failed(error);
  }
}

export async function createFinanceEntry(
  form: FormData,
): Promise<FinanceActionState> {
  try {
    const access = await requireFinanceAccess();
    const today = businessDate();
    const kindRaw = String(form.get("kind") ?? "");
    const kind = kindRaw === "entrada" ? "receivable" : "payable";
    if (kindRaw !== "entrada" && kindRaw !== "saida")
      throw new ValidationError("Escolha se o lançamento é entrada ou saída.");
    const description = String(form.get("description") ?? "").trim();
    if (description.length < 3 || description.length > 240)
      throw new ValidationError(
        "Descreva o lançamento com 3 a 240 caracteres.",
      );
    const amount = moneyField(form, "amount");
    const competenceOn = dateField(form, "competence_on", "a data");
    const paidNow = form.get("paid_now") === "on";
    if (paidNow && competenceOn > today)
      throw new ValidationError(
        "A data do pagamento não pode estar no futuro.",
      );
    const dueOn = paidNow
      ? competenceOn
      : dateField(form, "due_on", "o vencimento");
    const categoryRaw = String(form.get("expense_category") ?? "").trim();
    if (kind === "payable" && categoryRaw && !isExpenseCategory(categoryRaw))
      throw new ValidationError("Escolha uma categoria de despesa válida.");
    const snapshot = await financeSnapshot(access.supabase);
    const created = await command(
      access.supabase,
      String(form.get("command_id") ?? ""),
      "title_create",
      {
        kind,
        description,
        amount,
        competence_on: competenceOn,
        due_on: dueOn,
        ...(kind === "payable" && categoryRaw
          ? { expense_category: categoryRaw }
          : {}),
      },
    );
    const titleId = created?.id ? String(created.id) : "";
    if (!titleId)
      throw new ValidationError("Não foi possível registrar o lançamento.");
    if (paidNow) {
      if (competenceOn > today)
        throw new ValidationError(
          "A data do pagamento não pode estar no futuro.",
        );
      const accountId = await ensureAccount(
        access.supabase,
        snapshot,
        String(form.get("account_command_id") ?? ""),
      );
      await command(
        access.supabase,
        String(form.get("settle_command_id") ?? ""),
        "settle",
        {
          title_id: titleId,
          account_id: accountId,
          amount,
          paid_on: competenceOn,
        },
      );
    }
    refreshFinance();
    return {
      success: paidNow
        ? "Lançamento registrado e baixado no extrato."
        : "Lançamento registrado em aberto.",
    };
  } catch (error) {
    return failed(error);
  }
}

export async function savePulpPrice(
  form: FormData,
): Promise<FinanceActionState> {
  try {
    const access = await requireFinanceAccess();
    const variantId = String(form.get("variant_id") ?? "");
    if (!isUuid(variantId))
      throw new ValidationError("Produto inválido. Atualize a página.");
    const source = String(form.get("source") ?? "margin");
    const marginRaw = String(form.get("target_margin_pct") ?? "").trim();
    const priceRaw = String(form.get("sale_price") ?? "").trim();
    const { loadFinanceBoardData } = await import("@/lib/finance/load");
    const board = await loadFinanceBoardData(access);
    const row = board.pricing.find((item) => item.variantId === variantId);
    const totalCost = row?.breakdown.totalCost ?? null;
    let targetMarginPct =
      marginRaw === ""
        ? DEFAULT_TARGET_MARGIN_PCT
        : parseTargetMarginPct(marginRaw);
    let salePrice = priceRaw ? parseMoney(priceRaw) : null;
    if (source === "price") {
      if (salePrice === null || salePrice <= 0)
        throw new ValidationError("Informe um preço de venda válido.");
      if (totalCost === null || totalCost <= 0)
        throw new ValidationError(
          "Não há custo unitário para calcular a margem deste preço.",
        );
      targetMarginPct = marginFromSalePrice(totalCost, salePrice);
      if (targetMarginPct === null)
        throw new ValidationError(
          `Informe um preço que resulte em margem entre ${MIN_TARGET_MARGIN_PCT}% e ${MAX_TARGET_MARGIN_PCT}%.`,
        );
    } else {
      if (targetMarginPct === null)
        throw new ValidationError(
          `Informe uma margem entre ${MIN_TARGET_MARGIN_PCT}% e ${MAX_TARGET_MARGIN_PCT}%.`,
        );
      salePrice = suggestedSalePrice(totalCost, targetMarginPct);
    }
    const { error } = await access.supabase
      .from("finance_product_prices")
      .upsert(
        {
          variant_id: variantId,
          target_margin_pct: targetMarginPct,
          sale_price: salePrice,
          updated_by: access.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "variant_id" },
      );
    if (error)
      throw new ValidationError(
        "Não foi possível salvar o preço. Confira se a atualização do banco já foi aplicada.",
      );
    refreshFinance();
    return { success: "Preço e margem salvos." };
  } catch (error) {
    return failed(error);
  }
}

export async function registerInternalSale(
  form: FormData,
): Promise<FinanceActionState> {
  try {
    const access = await requireFinanceAccess();
    const today = businessDate();
    const variantId = String(form.get("variant_id") ?? "");
    if (!isUuid(variantId))
      throw new ValidationError("Escolha a polpa vendida.");
    const quantity = Number(
      String(form.get("quantity") ?? "")
        .trim()
        .replace(",", "."),
    );
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 999999)
      throw new ValidationError("Informe a quantidade vendida.");
    const unitPrice = parseMoney(String(form.get("unit_price") ?? ""));
    if (unitPrice === null || unitPrice <= 0)
      throw new ValidationError("Informe o preço unitário da venda.");
    const soldOn = dateField(form, "sold_on", "a data da venda");
    if (soldOn > today)
      throw new ValidationError("A data da venda não pode estar no futuro.");
    const channel =
      String(form.get("sale_channel") ?? "Cantinho Frio").trim() ||
      "Cantinho Frio";
    if (channel.length > 80)
      throw new ValidationError("Informe um canal de venda válido.");
    const productName =
      String(form.get("product_name") ?? "Polpa").trim() || "Polpa";
    const amount = Number((quantity * unitPrice).toFixed(2));
    if (amount <= 0) throw new ValidationError("O valor da venda é inválido.");
    const snapshot = await financeSnapshot(access.supabase);
    const created = await command(
      access.supabase,
      String(form.get("command_id") ?? ""),
      "title_create",
      {
        kind: "receivable",
        description: `Venda ${channel} · ${productName} · ${quantity} un`,
        amount: amount.toFixed(2),
        competence_on: soldOn,
        due_on: soldOn,
        sale_variant_id: variantId,
        sale_quantity: quantity.toFixed(3),
        sale_unit_price: unitPrice.toFixed(2),
        sale_channel: channel,
      },
    );
    const titleId = created?.id ? String(created.id) : "";
    if (!titleId)
      throw new ValidationError("Não foi possível registrar a venda.");
    const accountId = await ensureAccount(
      access.supabase,
      snapshot,
      String(form.get("account_command_id") ?? ""),
    );
    await command(
      access.supabase,
      String(form.get("settle_command_id") ?? ""),
      "settle",
      {
        title_id: titleId,
        account_id: accountId,
        amount: amount.toFixed(2),
        paid_on: soldOn,
      },
    );
    refreshFinance();
    return { success: "Venda registrada no extrato." };
  } catch (error) {
    return failed(error);
  }
}

function optionalNumber(form: FormData, key: string) {
  const raw = String(form.get(key) ?? "")
    .trim()
    .replace(",", ".");
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0)
    throw new ValidationError("Confira os valores de custo informados.");
  return value;
}

function optionalMoney(form: FormData, key: string) {
  const raw = String(form.get(key) ?? "").trim();
  if (!raw) return null;
  const value = parseMoney(raw);
  if (value === null || value < 0)
    throw new ValidationError("Confira os valores em reais informados.");
  return value;
}

export async function saveCostSettings(
  form: FormData,
): Promise<FinanceActionState> {
  try {
    const access = await requireFinanceAccess();
    const { error } = await access.supabase
      .from("finance_cost_settings")
      .upsert(
        {
          id: true,
          labor_hourly_cost: optionalMoney(form, "labor_hourly_cost"),
          monthly_salary: optionalMoney(form, "monthly_salary"),
          hours_per_month: optionalNumber(form, "hours_per_month"),
          minutes_per_pack: optionalNumber(form, "minutes_per_pack"),
          packs_per_hour: optionalNumber(form, "packs_per_hour"),
          energy_hourly_cost: optionalMoney(form, "energy_hourly_cost"),
          monthly_energy: optionalMoney(form, "monthly_energy"),
          monthly_fixed_costs: optionalMoney(form, "monthly_fixed_costs"),
          monthly_pack_volume: optionalNumber(form, "monthly_pack_volume"),
          updated_by: access.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      );
    if (error)
      throw new ValidationError(
        "Não foi possível salvar as premissas de custo. Confira se a atualização do banco já foi aplicada.",
      );
    refreshFinance();
    return { success: "Premissas de custo salvas." };
  } catch (error) {
    return failed(error);
  }
}

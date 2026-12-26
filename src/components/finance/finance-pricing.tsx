"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  registerInternalSale,
  saveCostSettings,
  savePulpPrice,
  type FinanceActionState,
} from "@/app/dashboard/financeiro/actions";
import { suggestCostSettings } from "@/app/dashboard/financeiro/suggest-costs";
import { Icon } from "@/components/inventory/icon";
import { MaskedInput } from "@/components/masked-input";
import { money } from "@/lib/inventory/format";
import { finishedPulpPackagingLabel } from "@/lib/inventory/finished-pulp";
import { formatMoneyInput, maskMoneyBlur, parseMoney } from "@/lib/formatters";
import type { CostSuggestion } from "@/lib/finance/cost-suggestion";
import {
  DEFAULT_TARGET_MARGIN_PCT,
  MAX_TARGET_MARGIN_PCT,
  MIN_TARGET_MARGIN_PCT,
  effectiveTargetMarginPct,
  marginFromSalePrice,
  parseTargetMarginPct,
  suggestedSalePrice,
  type FinanceCostSettings,
  type PulpPricingRow,
} from "@/lib/finance/pricing";

function moneyDefault(value: number | null) {
  return value !== null ? value.toFixed(2).replace(".", ",") : "";
}

function numberDefault(value: number | null | undefined) {
  return value !== null && value !== undefined ? String(value) : "";
}

function marginInputValue(value: number | null | undefined) {
  return String(effectiveTargetMarginPct(value));
}

function priceInputValue(totalCost: number, marginPct: number) {
  const price = suggestedSalePrice(totalCost, marginPct);
  return price !== null ? formatMoneyInput(price) : "";
}

function marginRangeMessage() {
  return `Informe uma margem entre ${MIN_TARGET_MARGIN_PCT}% e ${MAX_TARGET_MARGIN_PCT}%.`;
}

function showFieldError(
  setStatus: (status: PriceSaveStatus) => void,
  setError: (error: string) => void,
  message: string,
) {
  setStatus("error");
  setError(message);
}

const PRICE_SAVE_DELAY_MS = 450;

type PriceSaveStatus = "idle" | "saving" | "saved" | "error";
type PriceEditSource = "margin" | "price";

function ProductPriceCard({
  row,
  onSaved,
}: {
  row: PulpPricingRow;
  onSaved: () => void;
}) {
  const initialMargin = effectiveTargetMarginPct(row.targetMarginPct);
  const [margin, setMargin] = useState(() => marginInputValue(initialMargin));
  const [price, setPrice] = useState(() =>
    priceInputValue(row.breakdown.totalCost, initialMargin),
  );
  const [focused, setFocused] = useState<PriceEditSource | null>(null);
  const [status, setStatus] = useState<PriceSaveStatus>("idle");
  const [error, setError] = useState("");
  const savedMarginRef = useRef(initialMargin);
  const savedPriceRef = useRef(
    suggestedSalePrice(row.breakdown.totalCost, initialMargin),
  );
  const persistedRef = useRef(row.targetMarginPct !== null);
  const timerRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const onSavedRef = useRef(onSaved);
  const unsavedOnMountRef = useRef(row.targetMarginPct === null);
  const parsedMargin = parseTargetMarginPct(margin);
  const displayedPrice =
    focused === "price" || status === "error"
      ? price
      : parsedMargin !== null
        ? priceInputValue(row.breakdown.totalCost, parsedMargin)
        : price;

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  const persist = useCallback(
    async (
      nextMargin: number,
      nextPrice: number | null,
      source: PriceEditSource,
      refresh = true,
    ) => {
      if (
        persistedRef.current &&
        nextMargin === savedMarginRef.current &&
        nextPrice === savedPriceRef.current
      )
        return;
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setStatus("saving");
      setError("");
      const form = new FormData();
      form.set("variant_id", row.variantId);
      form.set("source", source);
      form.set("target_margin_pct", String(nextMargin));
      if (nextPrice !== null)
        form.set("sale_price", formatMoneyInput(nextPrice));
      const result = await savePulpPrice(form);
      if (requestId !== requestIdRef.current) return;
      if (result.error) {
        setStatus("error");
        setError(result.error);
        return;
      }
      savedMarginRef.current = nextMargin;
      savedPriceRef.current = nextPrice;
      persistedRef.current = true;
      setStatus("saved");
      if (refresh) onSavedRef.current();
    },
    [row.variantId],
  );

  function scheduleSave(
    source: PriceEditSource,
    nextMargin: number | null,
    nextPrice: number | null,
  ) {
    clearTimer();
    if (nextMargin === null) {
      setStatus("idle");
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void persist(nextMargin, nextPrice, source);
    }, PRICE_SAVE_DELAY_MS);
  }

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  useEffect(() => {
    if (unsavedOnMountRef.current) {
      unsavedOnMountRef.current = false;
      void persist(
        DEFAULT_TARGET_MARGIN_PCT,
        suggestedSalePrice(row.breakdown.totalCost, DEFAULT_TARGET_MARGIN_PCT),
        "margin",
        false,
      );
    }
    return () => clearTimer();
  }, [persist, row.breakdown.totalCost, row.variantId]);

  return (
    <div className="finance-price-form">
      <label>
        Margem %
        <input
          name={`target_margin_pct_${row.variantId}`}
          inputMode="decimal"
          value={margin}
          aria-invalid={parsedMargin === null}
          onFocus={() => {
            setFocused("margin");
          }}
          onChange={(event) => {
            const next = event.target.value;
            setMargin(next);
            setError("");
            const parsed = parseTargetMarginPct(next);
            const nextPrice =
              parsed === null
                ? null
                : suggestedSalePrice(row.breakdown.totalCost, parsed);
            if (nextPrice !== null) setPrice(formatMoneyInput(nextPrice));
            scheduleSave("margin", parsed, nextPrice);
          }}
          onBlur={() => {
            setFocused(null);
            clearTimer();
            const parsed = parseTargetMarginPct(margin);
            if (parsed === null) {
              showFieldError(
                setStatus,
                setError,
                margin.trim() ? marginRangeMessage() : "Informe a margem.",
              );
              return;
            }
            const nextPrice = suggestedSalePrice(
              row.breakdown.totalCost,
              parsed,
            );
            setMargin(String(parsed));
            if (nextPrice !== null) setPrice(formatMoneyInput(nextPrice));
            void persist(parsed, nextPrice, "margin");
          }}
        />
      </label>
      <label>
        Preço
        <input
          name={`sale_price_${row.variantId}`}
          inputMode="decimal"
          value={displayedPrice}
          aria-invalid={
            displayedPrice !== "" && parseMoney(displayedPrice) === null
          }
          onFocus={() => {
            setFocused("price");
            setPrice(displayedPrice);
          }}
          onChange={(event) => {
            const next = event.target.value;
            setPrice(next);
            setError("");
            const parsed = parseMoney(next);
            const nextMargin = marginFromSalePrice(
              row.breakdown.totalCost,
              parsed,
            );
            if (nextMargin !== null) setMargin(String(nextMargin));
            scheduleSave("price", nextMargin, parsed);
          }}
          onBlur={() => {
            setFocused(null);
            clearTimer();
            const formatted = maskMoneyBlur(price);
            const parsed = parseMoney(formatted);
            const nextMargin = marginFromSalePrice(
              row.breakdown.totalCost,
              parsed,
            );
            if (parsed === null || parsed <= 0) {
              showFieldError(
                setStatus,
                setError,
                price.trim()
                  ? "Informe um preço de venda válido."
                  : "Informe o preço.",
              );
              return;
            }
            if (row.breakdown.totalCost <= 0) {
              showFieldError(
                setStatus,
                setError,
                "Não há custo unitário para calcular a margem deste preço.",
              );
              return;
            }
            if (nextMargin === null) {
              showFieldError(setStatus, setError, marginRangeMessage());
              return;
            }
            setPrice(formatMoneyInput(parsed));
            setMargin(String(nextMargin));
            void persist(nextMargin, parsed, "price");
          }}
        />
      </label>
      <span
        className={`finance-price-status${status === "error" ? " text-danger" : ""}`}
        role={status === "error" ? "alert" : "status"}
      >
        {status === "saving"
          ? "Salvando…"
          : status === "saved"
            ? "Salvo"
            : status === "error"
              ? error || "Não foi possível salvar."
              : ""}
      </span>
    </div>
  );
}

type CostDraft = {
  labor_hourly_cost: string;
  monthly_salary: string;
  hours_per_month: string;
  minutes_per_pack: string;
  packs_per_hour: string;
  energy_hourly_cost: string;
  monthly_energy: string;
  monthly_fixed_costs: string;
  monthly_pack_volume: string;
};

function draftFromSettings(
  costSettings: FinanceCostSettings,
  suggestedPackVolume: number,
): CostDraft {
  return {
    labor_hourly_cost: moneyDefault(costSettings.laborHourlyCost),
    monthly_salary: moneyDefault(costSettings.monthlySalary),
    hours_per_month: numberDefault(costSettings.hoursPerMonth),
    minutes_per_pack: numberDefault(costSettings.minutesPerPack),
    packs_per_hour: numberDefault(costSettings.packsPerHour),
    energy_hourly_cost: moneyDefault(costSettings.energyHourlyCost),
    monthly_energy: moneyDefault(costSettings.monthlyEnergy),
    monthly_fixed_costs: moneyDefault(costSettings.monthlyFixedCosts),
    monthly_pack_volume: numberDefault(
      costSettings.monthlyPackVolume ?? (suggestedPackVolume || null),
    ),
  };
}

function applySuggestion(
  draft: CostDraft,
  suggestion: CostSuggestion,
): CostDraft {
  return {
    labor_hourly_cost:
      suggestion.labor_hourly_cost !== null
        ? moneyDefault(suggestion.labor_hourly_cost)
        : draft.labor_hourly_cost,
    monthly_salary:
      suggestion.monthly_salary !== null
        ? moneyDefault(suggestion.monthly_salary)
        : draft.monthly_salary,
    hours_per_month:
      suggestion.hours_per_month !== null
        ? numberDefault(suggestion.hours_per_month)
        : draft.hours_per_month,
    minutes_per_pack:
      suggestion.minutes_per_pack !== null
        ? numberDefault(suggestion.minutes_per_pack)
        : draft.minutes_per_pack,
    packs_per_hour:
      suggestion.packs_per_hour !== null
        ? numberDefault(suggestion.packs_per_hour)
        : draft.packs_per_hour,
    energy_hourly_cost:
      suggestion.energy_hourly_cost !== null
        ? moneyDefault(suggestion.energy_hourly_cost)
        : draft.energy_hourly_cost,
    monthly_energy:
      suggestion.monthly_energy !== null
        ? moneyDefault(suggestion.monthly_energy)
        : draft.monthly_energy,
    monthly_fixed_costs:
      suggestion.monthly_fixed_costs !== null
        ? moneyDefault(suggestion.monthly_fixed_costs)
        : draft.monthly_fixed_costs,
    monthly_pack_volume:
      suggestion.monthly_pack_volume !== null
        ? numberDefault(suggestion.monthly_pack_volume)
        : draft.monthly_pack_volume,
  };
}

export function FinancePricing({
  pricing,
  costSettings,
  suggestedPackVolume,
  today,
}: {
  pricing: PulpPricingRow[];
  costSettings: FinanceCostSettings;
  suggestedPackVolume: number;
  today: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<FinanceActionState>({});
  const [pending, setPending] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState<CostSuggestion | null>(null);
  const [suggestionNote, setSuggestionNote] = useState("");
  const [draft, setDraft] = useState(() =>
    draftFromSettings(costSettings, suggestedPackVolume),
  );
  const [saleOpen, setSaleOpen] = useState(false);
  const saleDialog = useRef<HTMLDialogElement>(null);
  const [variantId, setVariantId] = useState(pricing[0]?.variantId ?? "");
  const selected = useMemo(
    () => pricing.find((row) => row.variantId === variantId) ?? pricing[0],
    [pricing, variantId],
  );

  useEffect(() => {
    const element = saleDialog.current;
    if (saleOpen && selected && element && !element.open) element.showModal();
  }, [saleOpen, selected]);

  async function submit(
    action: (form: FormData) => Promise<FinanceActionState>,
    form: FormData,
  ) {
    if (pending) return;
    setPending(true);
    const result = await action(form);
    setState(result);
    setPending(false);
    if (result.success) router.refresh();
    return result;
  }

  async function saveSale(form: FormData) {
    form.set("command_id", crypto.randomUUID());
    form.set("settle_command_id", crypto.randomUUID());
    form.set("account_command_id", crypto.randomUUID());
    const result = await submit(registerInternalSale, form);
    if (result?.success) setSaleOpen(false);
  }

  async function suggest() {
    if (suggesting || pending) return;
    setSuggesting(true);
    setState({});
    const result = await suggestCostSettings();
    setSuggesting(false);
    if (result.error) {
      setState({ error: result.error });
      return;
    }
    if (result.suggestion) {
      setSuggestion(result.suggestion);
      setSuggestionNote(result.note ?? "");
      setDraft((current) => applySuggestion(current, result.suggestion!));
    }
  }

  function updateDraft(key: keyof CostDraft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return (
    <details className="panel finance-side-panel no-print">
      <summary className="finance-side-summary">Custo e Precificação</summary>
      <div className="finance-side-body">
        <p className="muted">
          O custo total de cada pacote de 100g soma o custo direto da produção
          com mão de obra, energia e o rateio dos custos fixos da fábrica. Os
          campos são opcionais e podem ficar zerados.
        </p>
        <div className="finance-toolbar">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={suggesting || pending}
            onClick={() => void suggest()}
          >
            <Icon name="bot" size={18} />
            {suggesting ? "Liza está sugerindo…" : "Sugerir com a Liza"}
          </button>
        </div>
        {suggestion && (
          <div className="finance-liza-suggestion" role="status">
            <p>
              <strong>Rascunho da Liza.</strong> Revise os campos e clique em
              Salvar premissas para gravar.
            </p>
            {suggestionNote && <p className="muted">{suggestionNote}</p>}
            <dl>
              <div>
                <dt>Mão de obra</dt>
                <dd>{suggestion.labor_explanation}</dd>
              </div>
              <div>
                <dt>Energia / máquinas</dt>
                <dd>{suggestion.energy_explanation}</dd>
              </div>
              <div>
                <dt>Custos fixos</dt>
                <dd>{suggestion.fixed_explanation}</dd>
              </div>
            </dl>
            {suggestion.gaps.length > 0 && (
              <ul>
                {suggestion.gaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            )}
            {suggestion.alerts.length > 0 && (
              <ul className="finance-liza-alerts">
                {suggestion.alerts.map((alert) => (
                  <li key={alert}>{alert}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <form
          action={async (form) => {
            await submit(saveCostSettings, form);
          }}
          className="finance-cost-grid"
        >
          <fieldset>
            <legend>Mão de obra</legend>
            <label>
              Custo/hora
              <MaskedInput
                name="labor_hourly_cost"
                mask="money"
                value={draft.labor_hourly_cost}
                onValueChange={(value) =>
                  updateDraft("labor_hourly_cost", value)
                }
              />
            </label>
            <label>
              Salário mensal
              <MaskedInput
                name="monthly_salary"
                mask="money"
                value={draft.monthly_salary}
                onValueChange={(value) => updateDraft("monthly_salary", value)}
              />
            </label>
            <label>
              Horas/mês
              <input
                name="hours_per_month"
                inputMode="decimal"
                value={draft.hours_per_month}
                onChange={(event) =>
                  updateDraft("hours_per_month", event.target.value)
                }
              />
            </label>
            <label>
              Minutos por pacote
              <input
                name="minutes_per_pack"
                inputMode="decimal"
                value={draft.minutes_per_pack}
                onChange={(event) =>
                  updateDraft("minutes_per_pack", event.target.value)
                }
              />
            </label>
            <label>
              Pacotes por hora
              <input
                name="packs_per_hour"
                inputMode="decimal"
                value={draft.packs_per_hour}
                onChange={(event) =>
                  updateDraft("packs_per_hour", event.target.value)
                }
              />
            </label>
          </fieldset>
          <fieldset>
            <legend>Energia / máquinas</legend>
            <label>
              Custo/hora
              <MaskedInput
                name="energy_hourly_cost"
                mask="money"
                value={draft.energy_hourly_cost}
                onValueChange={(value) =>
                  updateDraft("energy_hourly_cost", value)
                }
              />
            </label>
            <label>
              Rateio mensal
              <MaskedInput
                name="monthly_energy"
                mask="money"
                value={draft.monthly_energy}
                onValueChange={(value) => updateDraft("monthly_energy", value)}
              />
            </label>
          </fieldset>
          <fieldset>
            <legend>Custos fixos da operação</legend>
            <label>
              Água, freezer, manutenção e outros / mês
              <MaskedInput
                name="monthly_fixed_costs"
                mask="money"
                value={draft.monthly_fixed_costs}
                onValueChange={(value) =>
                  updateDraft("monthly_fixed_costs", value)
                }
              />
            </label>
            <label>
              Pacotes no mês
              <input
                name="monthly_pack_volume"
                inputMode="decimal"
                value={draft.monthly_pack_volume}
                onChange={(event) =>
                  updateDraft("monthly_pack_volume", event.target.value)
                }
              />
            </label>
            {suggestedPackVolume > 0 && (
              <p className="muted">
                Produção real deste mês: {suggestedPackVolume} pacotes.
              </p>
            )}
          </fieldset>
          <button
            className="btn btn-secondary"
            type="submit"
            disabled={pending}
          >
            Salvar premissas
          </button>
        </form>

        {pricing.length ? (
          <ul className="finance-pricing-list">
            {pricing.map((row) => (
              <li key={row.variantId} className="finance-pricing-card">
                <strong>
                  {finishedPulpPackagingLabel(
                    row.productName,
                    row.variantName,
                    1,
                  )}
                </strong>
                <dl className="finance-cost-breakdown">
                  <div>
                    <dt>Custo direto (fruta + embalagem)</dt>
                    <dd>{money(row.breakdown.directCost, 4)}</dd>
                  </div>
                  <div>
                    <dt>Mão de obra</dt>
                    <dd>{money(row.breakdown.laborCost, 4)}</dd>
                  </div>
                  <div>
                    <dt>Energia / máquinas</dt>
                    <dd>{money(row.breakdown.energyCost, 4)}</dd>
                  </div>
                  <div>
                    <dt>Custos fixos (rateio)</dt>
                    <dd>{money(row.breakdown.fixedCost, 4)}</dd>
                  </div>
                  <div>
                    <dt>Custo total unitário</dt>
                    <dd>{money(row.breakdown.totalCost, 4)}</dd>
                  </div>
                </dl>
                <ProductPriceCard row={row} onSaved={() => router.refresh()} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            Cadastre as polpas prontas para definir preço e margem.
          </p>
        )}
        <div className="finance-toolbar">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!pricing.length}
            onClick={() => {
              setState({});
              setSaleOpen(true);
            }}
          >
            Registrar venda / retirada
          </button>
        </div>
        {state.error && (
          <p className="text-sm text-danger" role="alert">
            {state.error}
          </p>
        )}
        {state.success && (
          <p className="notice" role="status">
            {state.success}
          </p>
        )}
      </div>
      {saleOpen && selected && (
        <dialog
          ref={saleDialog}
          className="finance-dialog"
          aria-labelledby="finance-sale-title"
          onClose={() => setSaleOpen(false)}
        >
          <form action={saveSale} className="finance-dialog-form">
            <h2 id="finance-sale-title">Venda / retirada</h2>
            <label>
              Canal
              <input
                name="sale_channel"
                defaultValue="Cantinho Frio"
                maxLength={80}
                required
              />
            </label>
            <label>
              Produto
              <select
                name="variant_id"
                value={selected.variantId}
                onChange={(event) => setVariantId(event.target.value)}
              >
                {pricing.map((row) => (
                  <option key={row.variantId} value={row.variantId}>
                    {finishedPulpPackagingLabel(
                      row.productName,
                      row.variantName,
                      1,
                    )}
                  </option>
                ))}
              </select>
            </label>
            <input
              type="hidden"
              name="product_name"
              value={finishedPulpPackagingLabel(
                selected.productName,
                selected.variantName,
                1,
              )}
            />
            <label>
              Quantidade
              <input
                name="quantity"
                inputMode="decimal"
                required
                placeholder="Ex.: 20"
              />
            </label>
            <label>
              Preço unitário
              <MaskedInput
                name="unit_price"
                mask="money"
                required
                defaultValue={moneyDefault(selected.salePrice)}
              />
            </label>
            <label>
              Data
              <input
                type="date"
                name="sold_on"
                defaultValue={today}
                max={today}
                required
              />
            </label>
            {state.error && (
              <p className="text-sm text-danger" role="alert">
                {state.error}
              </p>
            )}
            <div className="finance-dialog-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => saleDialog.current?.close()}
              >
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={pending}
              >
                {pending ? "Salvando…" : "Registrar venda"}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </details>
  );
}

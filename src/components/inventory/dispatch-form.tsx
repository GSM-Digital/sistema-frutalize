"use client";

import { useOverlayFocus } from "@/components/use-overlay-focus";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { dispatchMerchandise } from "@/app/dashboard/despachos/actions";
import { money, quantityInWords } from "@/lib/inventory/format";
import {
  allocateDispatchLots,
  dispatchPriceSourceLabel,
  type DispatchStockOption,
} from "@/lib/inventory/dispatch";
import { applyMask, maskMoneyBlur, parseMoney } from "@/lib/formatters";
import type { ActionState } from "@/lib/inventory/types";
import { PaymentAccountFields } from "@/components/inventory/payment-account-fields";
import type {
  FinancialAccountOption,
  PaymentMethodOption,
} from "@/lib/finance/accounts";

type DispatchStep = "details" | "items" | "review";

type DispatchDraft = {
  key: string;
  variant_id: string;
  quantity: string;
  unit_price: string;
};

function blankItem(key: string, option?: DispatchStockOption): DispatchDraft {
  return {
    key,
    variant_id: option?.variantId ?? "",
    quantity: "",
    unit_price: option?.salePrice
      ? option.salePrice.toFixed(2).replace(".", ",")
      : "",
  };
}

function quantityValue(value: string) {
  return Number(value.trim().replace(",", "."));
}

function moneyValue(value: string) {
  return parseMoney(value);
}

function defaultCustomerId(customers: { id: string; name: string }[]): string {
  return (
    customers.find((customer) => customer.name === "Cantinho Frio")?.id ??
    customers[0]?.id ??
    ""
  );
}

function DispatchStepButton({
  id,
  number,
  title,
  description,
  open,
  complete,
  locked = false,
  onClick,
}: {
  id: DispatchStep;
  number: number;
  title: string;
  description: string;
  open: boolean;
  complete: boolean;
  locked?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="receipt-step-button"
      id={`receipt-step-${id}`}
      aria-expanded={open}
      aria-controls={`receipt-step-${id}-content`}
      disabled={locked}
      onClick={onClick}
    >
      <span
        className={`receipt-step-marker${complete ? " is-complete" : ""}`}
        aria-hidden="true"
      >
        {complete ? "✓" : number}
      </span>
      <span className="receipt-step-label">
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <span className="receipt-step-status">
        {locked
          ? "Aguardando etapa anterior"
          : complete
            ? "Concluído"
            : open
              ? "Em preenchimento"
              : "Pendente"}
      </span>
      <span className="sr-only">
        {locked
          ? "Conclua a etapa anterior para abrir"
          : complete
            ? "Etapa concluída"
            : "Etapa pendente"}
      </span>
      <span className="receipt-step-chevron" aria-hidden="true" />
    </button>
  );
}

export function DispatchForm({
  options,
  customers,
  requestId,
  today,
  paymentMethods = [],
  accounts = [],
}: {
  options: DispatchStockOption[];
  customers: { id: string; name: string }[];
  requestId: string;
  today: string;
  paymentMethods?: PaymentMethodOption[];
  accounts?: FinancialAccountOption[];
}) {
  const [customerId, setCustomerId] = useState(() =>
    defaultCustomerId(customers),
  );
  const [dispatchedOn, setDispatchedOn] = useState(today);
  const [notes, setNotes] = useState("");
  const [paid, setPaid] = useState(true);
  const [paidOn, setPaidOn] = useState(today);
  const [dueOn, setDueOn] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [accountId, setAccountId] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [items, setItems] = useState<DispatchDraft[]>([blankItem("item-1")]);
  const [activeStep, setActiveStep] = useState<DispatchStep | null>(null);
  const [expandedItemKey, setExpandedItemKey] = useState<string | null>(
    "item-1",
  );
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDrag, setPickerDrag] = useState(0);
  const [pickerDragging, setPickerDragging] = useState(false);
  const pickerDragStart = useRef<number | null>(null);
  const pickerContentTouchStart = useRef<number | null>(null);
  const pickerCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [operationId, setOperationId] = useState(requestId);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, data: FormData) => {
      const result = await dispatchMerchandise(previous, data);
      if (result.success) {
        setOperationId(crypto.randomUUID());
        setCustomerId(defaultCustomerId(customers));
        setDispatchedOn(today);
        setNotes("");
        setPaid(true);
        setPaidOn(today);
        setDueOn("");
        setPaymentMethod("");
        setAccountId("");
        setPaymentNotes("");
        setItems([blankItem("item-1")]);
        setActiveStep(null);
        setExpandedItemKey("item-1");
      }
      return result;
    },
    {},
  );
  const successNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.successId)
      successNotice.current?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      });
  }, [state.successId]);

  const optionById = new Map(
    options.map((option) => [option.variantId, option]),
  );
  const selectedCustomer = customers.find(
    (customer) => customer.id === customerId,
  );
  const destination = selectedCustomer?.name ?? "";
  const detailsComplete =
    Boolean(selectedCustomer) &&
    /^\d{4}-\d{2}-\d{2}$/.test(dispatchedOn) &&
    dispatchedOn <= today &&
    notes.trim().length <= 240 &&
    paymentMethod.trim().length <= 80 &&
    paymentNotes.trim().length <= 240 &&
    (paid ? Boolean(paidOn) && paidOn <= today : Boolean(dueOn));
  const itemComplete = (item: DispatchDraft) => {
    const option = optionById.get(item.variant_id);
    const quantity = quantityValue(item.quantity);
    return (
      Boolean(option) &&
      Number.isFinite(quantity) &&
      quantity > 0 &&
      quantity <= (option?.available ?? 0) &&
      (!option ||
        !["un", "pct", "cx"].includes(option.unit) ||
        Number.isInteger(quantity))
    );
  };
  const itemPriced = (item: DispatchDraft) => {
    const price = moneyValue(item.unit_price);
    return price !== null && price > 0;
  };
  const itemsComplete =
    items.length > 0 &&
    items.every(itemComplete) &&
    new Set(items.map((item) => item.variant_id).filter(Boolean)).size ===
      items.length;
  const pricesComplete = items.length > 0 && items.every(itemPriced);
  const canSubmit =
    detailsComplete && itemsComplete && pricesComplete && options.length > 0;
  const previousDetailsComplete = useRef(false);
  const previousItemsComplete = useRef(false);
  const toggleStep = (step: DispatchStep) =>
    setActiveStep((current) => (current === step ? null : step));

  useEffect(() => {
    if (pickerIndex !== null) return;
    const justCompleted = !previousDetailsComplete.current && detailsComplete;
    previousDetailsComplete.current = detailsComplete;
    if (
      justCompleted &&
      activeStep === "details" &&
      !document.activeElement?.matches("input, textarea")
    )
      setActiveStep("items");
  }, [detailsComplete, activeStep, pickerIndex]);
  useEffect(() => {
    if (pickerIndex !== null) return;
    const justCompleted = !previousItemsComplete.current && itemsComplete;
    previousItemsComplete.current = itemsComplete;
    if (
      justCompleted &&
      activeStep === "items" &&
      !document.activeElement?.matches("input, textarea")
    )
      setActiveStep("review");
  }, [itemsComplete, activeStep, pickerIndex]);

  const closePicker = () => {
    if (pickerCloseTimer.current) clearTimeout(pickerCloseTimer.current);
    setPickerOpen(false);
    setPickerDrag(0);
    pickerCloseTimer.current = setTimeout(() => setPickerIndex(null), 280);
  };
  const openPicker = (index: number) => {
    if (pickerCloseTimer.current) clearTimeout(pickerCloseTimer.current);
    setPickerIndex(index);
    setPickerOpen(false);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setPickerOpen(true)),
    );
  };
  const overlay = useRef<HTMLDivElement>(null);
  useOverlayFocus(overlay, pickerIndex !== null);
  useEffect(() => {
    if (pickerIndex === null) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const before = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePicker();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      body.style.position = before.position;
      body.style.top = before.top;
      body.style.width = before.width;
      window.scrollTo(0, scrollY);
    };
  }, [pickerIndex]);
  useEffect(
    () => () => {
      if (pickerCloseTimer.current) clearTimeout(pickerCloseTimer.current);
    },
    [],
  );

  const changeItem = <K extends keyof DispatchDraft>(
    index: number,
    key: K,
    value: DispatchDraft[K],
  ) => {
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item,
      ),
    );
  };
  const chooseItem = (index: number, variantId: string) => {
    const option = optionById.get(variantId);
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              variant_id: variantId,
              unit_price: option?.salePrice
                ? option.salePrice.toFixed(2).replace(".", ",")
                : item.unit_price,
            }
          : item,
      ),
    );
    closePicker();
  };
  const addItem = () => {
    const key = crypto.randomUUID();
    setItems((current) => [...current, blankItem(key)]);
    setExpandedItemKey(key);
  };
  const removeItem = (index: number) => {
    const remaining = items.filter((_, itemIndex) => itemIndex !== index);
    if (expandedItemKey === items[index].key)
      setExpandedItemKey(
        remaining[Math.min(index, remaining.length - 1)]?.key ?? null,
      );
    setItems(remaining);
  };

  const serializedItems = items.map((item) => {
    const option = optionById.get(item.variant_id);
    return {
      variant_id: item.variant_id,
      quantity: item.quantity,
      unit: option?.unit ?? "un",
      unit_price: item.unit_price,
    };
  });
  const totalAmount = items.reduce((total, item) => {
    const quantity = quantityValue(item.quantity);
    const price = moneyValue(item.unit_price);
    if (!Number.isFinite(quantity) || price === null) return total;
    return total + Number((quantity * price).toFixed(2));
  }, 0);
  const usedVariants = new Set(
    items.map((item) => item.variant_id).filter(Boolean),
  );

  return (
    <>
      {state.success && (
        <p ref={successNotice} role="status" className="form-success">
          {state.success}
        </p>
      )}
      <form action={action} className="inventory-form receipt-form">
        <input type="hidden" name="request_id" value={operationId} />
        <input type="hidden" name="customer_id" value={customerId} />
        <input type="hidden" name="destination" value={destination} />
        <input type="hidden" name="dispatched_on" value={dispatchedOn} />
        <input type="hidden" name="notes" value={notes} />
        <input type="hidden" name="paid" value={paid ? "true" : "false"} />
        <input type="hidden" name="paid_on" value={paid ? paidOn : ""} />
        <input type="hidden" name="due_on" value={paid ? "" : dueOn} />
        <input type="hidden" name="payment_method" value={paymentMethod} />
        <input type="hidden" name="account_id" value={paid ? accountId : ""} />
        <input type="hidden" name="payment_notes" value={paymentNotes} />
        <input
          type="hidden"
          name="items"
          value={JSON.stringify(serializedItems)}
        />

        <section
          className={`receipt-step${activeStep === "details" ? " is-open" : ""}`}
        >
          <DispatchStepButton
            id="details"
            number={1}
            title="Destino e dados do despacho"
            description="Cliente, data, observações e condição de pagamento"
            open={activeStep === "details"}
            complete={detailsComplete}
            onClick={() => toggleStep("details")}
          />
          <div
            id="receipt-step-details-content"
            className="receipt-step-content"
            role="region"
            aria-labelledby="receipt-step-details"
            aria-hidden={activeStep !== "details"}
            inert={activeStep !== "details"}
            onBlurCapture={(event) => {
              if (
                detailsComplete &&
                pickerIndex === null &&
                !(
                  event.relatedTarget instanceof Element &&
                  event.relatedTarget.closest(".receipt-step-button")
                ) &&
                !event.currentTarget.contains(event.relatedTarget)
              )
                setActiveStep("items");
            }}
          >
            <div className="receipt-step-inner">
              <fieldset disabled={pending}>
                <legend className="sr-only">Destino e dados do despacho</legend>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="dispatch-customer">Cliente *</label>
                    <select
                      id="dispatch-customer"
                      required
                      value={customerId}
                      onChange={(event) => setCustomerId(event.target.value)}
                    >
                      <option value="">Selecione o cliente</option>
                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name}
                        </option>
                      ))}
                    </select>
                    <p>
                      {customers.length
                        ? "Escolha um cliente cadastrado."
                        : "Cadastre um cliente para despachar a mercadoria."}{" "}
                      <Link
                        href="/dashboard/cadastros/clientes?novo=1"
                        className="text-link"
                      >
                        Cadastrar cliente
                      </Link>
                    </p>
                  </div>
                  <div className="field">
                    <label htmlFor="dispatch-date">Data do despacho *</label>
                    <input
                      id="dispatch-date"
                      type="date"
                      required
                      max={today}
                      value={dispatchedOn}
                      onChange={(event) => setDispatchedOn(event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="dispatch-notes">Observações</label>
                    <textarea
                      id="dispatch-notes"
                      rows={3}
                      maxLength={240}
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                      placeholder="Opcional. Ex.: entrega da manhã."
                    />
                  </div>
                </div>
                <div className="field receipt-payment">
                  <span className="field-label" id="dispatch-paid-label">
                    O valor já foi recebido?
                  </span>
                  <div
                    className="receipt-payment-choices"
                    role="radiogroup"
                    aria-labelledby="dispatch-paid-label"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={paid}
                      className={`receipt-payment-choice${paid ? " is-selected" : ""}`}
                      onClick={() => setPaid(true)}
                    >
                      Sim (Já foi recebido)
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={!paid}
                      className={`receipt-payment-choice${!paid ? " is-selected is-open" : ""}`}
                      onClick={() => setPaid(false)}
                    >
                      Não (A receber)
                    </button>
                  </div>
                  {paid ? (
                    <div className="form-grid receipt-payment-grid">
                      <div className="field">
                        <label htmlFor="dispatch-paid-on">
                          Data do recebimento
                        </label>
                        <input
                          id="dispatch-paid-on"
                          type="date"
                          max={today}
                          value={paidOn}
                          onChange={(event) => setPaidOn(event.target.value)}
                        />
                      </div>
                      <PaymentAccountFields
                        methods={paymentMethods}
                        accounts={accounts}
                        method={paymentMethod}
                        accountId={accountId}
                        methodFieldId="dispatch-payment-method"
                        accountFieldId="dispatch-account"
                        accountLabel="Conta / banco do recebimento"
                        onMethodChange={(method, nextAccountId) => {
                          setPaymentMethod(method);
                          setAccountId(nextAccountId);
                        }}
                        onAccountChange={setAccountId}
                      />
                    </div>
                  ) : (
                    <div className="form-grid receipt-payment-grid">
                      <div className="field">
                        <label htmlFor="dispatch-due-on">
                          Data de vencimento *
                        </label>
                        <input
                          id="dispatch-due-on"
                          type="date"
                          required
                          value={dueOn}
                          onChange={(event) => setDueOn(event.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="dispatch-payment-notes">
                          Condição / observação
                        </label>
                        <input
                          id="dispatch-payment-notes"
                          maxLength={240}
                          value={paymentNotes}
                          onChange={(event) =>
                            setPaymentNotes(event.target.value)
                          }
                          placeholder="Ex.: 15 dias, boleto do cliente"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </fieldset>
              <button
                type="button"
                className="btn btn-primary receipt-step-next"
                disabled={!detailsComplete || pending}
                onClick={() => setActiveStep("items")}
              >
                Continuar para os itens
              </button>
            </div>
          </div>
        </section>

        <section
          className={`receipt-step${activeStep === "items" ? " is-open" : ""}`}
        >
          <DispatchStepButton
            id="items"
            number={2}
            title="Itens a despachar"
            description={
              detailsComplete
                ? "Polpas prontas, quantidade e saldo disponível"
                : "Conclua o destino e os dados do despacho para abrir"
            }
            open={activeStep === "items"}
            complete={itemsComplete}
            locked={!detailsComplete}
            onClick={() => toggleStep("items")}
          />
          <div
            id="receipt-step-items-content"
            className="receipt-step-content"
            role="region"
            aria-labelledby="receipt-step-items"
            aria-hidden={activeStep !== "items"}
            inert={activeStep !== "items"}
          >
            <div className="receipt-step-inner">
              {options.length === 0 ? (
                <p className="receipt-review-note">
                  Não há polpas prontas disponíveis no estoque para despachar.
                </p>
              ) : (
                <div className="receipt-items">
                  {items.map((item, index) => {
                    const selected = optionById.get(item.variant_id);
                    const quantity = quantityValue(item.quantity);
                    const itemOpen = expandedItemKey === item.key;
                    const overStock =
                      Boolean(selected) &&
                      Number.isFinite(quantity) &&
                      quantity > (selected?.available ?? 0);
                    return (
                      <fieldset
                        key={item.key}
                        disabled={pending}
                        className={`receipt-item${itemOpen ? " is-open" : ""}`}
                      >
                        <legend className="sr-only">Item {index + 1}</legend>
                        <div className="receipt-item-heading">
                          <button
                            type="button"
                            id={`${item.key}-toggle`}
                            className="receipt-item-toggle"
                            aria-expanded={itemOpen}
                            aria-controls={`${item.key}-content`}
                            onClick={() =>
                              setExpandedItemKey((current) =>
                                current === item.key ? null : item.key,
                              )
                            }
                          >
                            <span className="receipt-item-label">
                              <strong>Item {index + 1}</strong>
                              <small>
                                {selected?.label || "Selecione a polpa pronta"}
                              </small>
                            </span>
                            <span className="receipt-item-status">
                              {itemComplete(item) ? "Concluído" : "Pendente"}
                            </span>
                            <span
                              className="receipt-step-chevron"
                              aria-hidden="true"
                            />
                          </button>
                          {items.length > 1 && (
                            <button
                              type="button"
                              className="receipt-remove-item"
                              aria-label={`Remover item ${index + 1}`}
                              title="Remover item"
                              onClick={() => removeItem(index)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        <div
                          id={`${item.key}-content`}
                          className="receipt-item-content"
                          role="region"
                          aria-labelledby={`${item.key}-toggle`}
                          aria-hidden={!itemOpen}
                          inert={!itemOpen}
                        >
                          <div className="receipt-item-inner">
                            <div className="form-grid receipt-core-grid">
                              <div className="field receipt-picker-field">
                                <span className="field-label">
                                  Polpa pronta *
                                </span>
                                <div className="receipt-picker-value">
                                  <div>
                                    <strong>
                                      {selected?.label ||
                                        "Nenhum produto selecionado"}
                                    </strong>
                                    {selected && (
                                      <small>
                                        Saldo disponível:{" "}
                                        {quantityInWords(
                                          selected.available,
                                          selected.unit,
                                        )}
                                      </small>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    className="btn btn-secondary receipt-picker-trigger"
                                    onClick={() => openPicker(index)}
                                  >
                                    {selected
                                      ? "Trocar produto"
                                      : "＋ Escolher produto"}
                                  </button>
                                </div>
                              </div>
                              <div className="field">
                                <label htmlFor={`${item.key}-quantity`}>
                                  Quantidade a enviar *
                                </label>
                                <input
                                  id={`${item.key}-quantity`}
                                  inputMode="decimal"
                                  required
                                  value={item.quantity}
                                  onChange={(event) =>
                                    changeItem(
                                      index,
                                      "quantity",
                                      event.target.value,
                                    )
                                  }
                                  placeholder="Ex.: 20"
                                />
                                {selected && (
                                  <p>
                                    Disponível:{" "}
                                    {quantityInWords(
                                      selected.available,
                                      selected.unit,
                                    )}
                                    {overStock
                                      ? " · quantidade acima do saldo"
                                      : ""}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </fieldset>
                    );
                  })}
                </div>
              )}
              <div className="receipt-item-actions">
                <button
                  type="button"
                  className="btn btn-secondary receipt-add-item"
                  disabled={
                    pending ||
                    options.length === 0 ||
                    items.length >= 50 ||
                    items.length >= options.length
                  }
                  onClick={addItem}
                >
                  ＋ Adicionar outro item deste despacho
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!itemsComplete || pending}
                  onClick={() => setActiveStep("review")}
                >
                  Conferir valores
                </button>
              </div>
            </div>
          </div>
        </section>

        <section
          className={`receipt-step${activeStep === "review" ? " is-open" : ""}`}
        >
          <DispatchStepButton
            id="review"
            number={3}
            title="Conferir e registrar"
            description={
              !detailsComplete
                ? "Conclua o destino e os dados do despacho para abrir"
                : !itemsComplete
                  ? "Conclua os itens a despachar para abrir"
                  : !pricesComplete
                    ? "Confira o preço unitário de cada item"
                    : "Revise preços, lotes e o total antes de salvar"
            }
            open={activeStep === "review"}
            complete={Boolean(state.success && activeStep === "review")}
            locked={!detailsComplete || !itemsComplete}
            onClick={() => toggleStep("review")}
          />
          <div
            id="receipt-step-review-content"
            className="receipt-step-content"
            role="region"
            aria-labelledby="receipt-step-review"
            aria-hidden={activeStep !== "review"}
            inert={activeStep !== "review"}
          >
            <div className="receipt-step-inner">
              <p className="receipt-review-note">
                {canSubmit
                  ? "Confira o destino, os lotes e os preços. Você pode voltar a qualquer etapa para corrigir as informações."
                  : "Complete o destino e todos os itens antes de registrar o despacho."}
              </p>
              <div className="receipt-summary" aria-live="polite">
                <span className="receipt-summary-count">
                  {destination.trim() || "Cliente não informado"}
                  {" · "}
                  {items.length} {items.length === 1 ? "item" : "itens"}
                  {" · "}
                  {paid
                    ? "Já foi recebido"
                    : dueOn
                      ? `A receber · vence ${dueOn.split("-").reverse().join("/")}`
                      : "A receber"}
                </span>
                <ol className="receipt-summary-items" role="list">
                  {items.map((item, index) => {
                    const selected = optionById.get(item.variant_id);
                    const quantity = quantityValue(item.quantity);
                    const price = moneyValue(item.unit_price);
                    const allocations =
                      selected && Number.isFinite(quantity)
                        ? allocateDispatchLots(selected.lots, quantity)
                        : null;
                    const subtotal =
                      Number.isFinite(quantity) && price !== null
                        ? Number((quantity * price).toFixed(2))
                        : null;
                    return (
                      <li key={item.key} className="receipt-summary-item">
                        <div className="receipt-summary-item-details">
                          <span>Item {index + 1}</span>
                          <strong>
                            {selected?.label || "Item não selecionado"}
                          </strong>
                          <small>
                            {selected && Number.isFinite(quantity)
                              ? quantityInWords(quantity, selected.unit)
                              : "Quantidade não informada"}
                            {price !== null
                              ? ` · ${money(price)} / ${selected?.unit ?? "un"}`
                              : ""}
                          </small>
                          {selected && (
                            <small>
                              {dispatchPriceSourceLabel(selected.priceSource)}
                            </small>
                          )}
                          {allocations && (
                            <small>
                              Lotes:{" "}
                              {allocations
                                .map(
                                  (allocation) =>
                                    `${allocation.code} (${quantityInWords(allocation.quantity, selected?.unit ?? "un")})`,
                                )
                                .join(", ")}
                            </small>
                          )}
                          <label
                            className="field"
                            htmlFor={`${item.key}-price`}
                          >
                            Preço unitário (R$)
                            <input
                              id={`${item.key}-price`}
                              inputMode="decimal"
                              value={item.unit_price}
                              onChange={(event) =>
                                changeItem(
                                  index,
                                  "unit_price",
                                  applyMask("money", event.target.value),
                                )
                              }
                              onBlur={(event) =>
                                changeItem(
                                  index,
                                  "unit_price",
                                  maskMoneyBlur(event.target.value),
                                )
                              }
                            />
                          </label>
                        </div>
                        <div className="receipt-summary-item-cost">
                          <small>Subtotal</small>
                          <strong>
                            {subtotal !== null
                              ? money(subtotal)
                              : "Valor não informado"}
                          </strong>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <div className="receipt-summary-total">
                  <span>Total do despacho</span>
                  <strong>{money(totalAmount)}</strong>
                </div>
              </div>
              <div className="receipt-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!canSubmit || pending}
                >
                  {pending ? "Salvando…" : "Registrar despacho"}
                </button>
              </div>
            </div>
          </div>
        </section>
        {state.error && (
          <p role="alert" className="form-error">
            {state.error}
          </p>
        )}
      </form>

      {pickerIndex !== null && (
        <div
          ref={overlay}
          className={`receipt-picker-backdrop${pickerOpen ? " receipt-picker-backdrop-open" : ""}`}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePicker();
          }}
        >
          <section
            className="receipt-picker-dialog"
            style={
              pickerOpen
                ? {
                    transform: `translateY(${pickerDrag}px)`,
                    transition: pickerDragging ? "none" : undefined,
                  }
                : undefined
            }
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            aria-labelledby="dispatch-picker-title"
            onTouchStart={(event) => {
              pickerContentTouchStart.current =
                event.currentTarget.scrollTop === 0
                  ? (event.touches[0]?.clientY ?? null)
                  : null;
            }}
            onTouchEnd={(event) => {
              if (pickerContentTouchStart.current === null) return;
              const distance =
                (event.changedTouches[0]?.clientY ??
                  pickerContentTouchStart.current) -
                pickerContentTouchStart.current;
              pickerContentTouchStart.current = null;
              if (distance > 90 && event.currentTarget.scrollTop === 0)
                closePicker();
            }}
          >
            <button
              type="button"
              className="receipt-picker-handle"
              aria-label="Deslize para baixo para fechar"
              onPointerDown={(event) => {
                pickerDragStart.current = event.clientY;
                setPickerDragging(true);
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (pickerDragStart.current !== null)
                  setPickerDrag(
                    Math.max(0, event.clientY - pickerDragStart.current),
                  );
              }}
              onPointerUp={(event) => {
                if (
                  pickerDragStart.current !== null &&
                  event.clientY - pickerDragStart.current > 80
                )
                  closePicker();
                pickerDragStart.current = null;
                setPickerDragging(false);
                setPickerDrag(0);
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onPointerCancel={() => {
                pickerDragStart.current = null;
                setPickerDragging(false);
                setPickerDrag(0);
              }}
            >
              <span aria-hidden="true" />
            </button>
            <header>
              <div>
                <h2 id="dispatch-picker-title">Escolher polpa pronta</h2>
              </div>
              <button
                type="button"
                className="receipt-picker-close"
                aria-label="Fechar"
                onClick={closePicker}
              >
                ×
              </button>
            </header>
            <div className="receipt-picker-choices">
              {options.map((option) => {
                const taken =
                  usedVariants.has(option.variantId) &&
                  items[pickerIndex]?.variant_id !== option.variantId;
                return (
                  <button
                    key={option.variantId}
                    type="button"
                    disabled={taken}
                    onClick={() => chooseItem(pickerIndex, option.variantId)}
                  >
                    <strong>{option.label}</strong>
                    <span>
                      {quantityInWords(option.available, option.unit)}{" "}
                      disponíveis
                      {option.salePrice
                        ? ` · ${money(option.salePrice)}`
                        : " · preço a conferir"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

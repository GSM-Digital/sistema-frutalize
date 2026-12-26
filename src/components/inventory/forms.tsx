"use client";
import { useOverlayFocus } from "@/components/use-overlay-focus";
import { EditForm } from "@/components/edit-form";
import { InvoicePhoto } from "./invoice-photo";
import { ReceiptPhoto } from "./receipt-photo";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  completeProduction,
  receiveDelivery,
  registerLotOperation,
  saveCatalog,
} from "@/app/dashboard/inventory-actions";
import { money, quantityInWords } from "@/lib/inventory/format";
import {
  applyMask,
  formatCnpj,
  formatCpfCnpj,
  formatPhone,
  maskInputMode,
  maskMaxLength,
  maskMoneyBlur,
  parseMoney,
  type InputMask,
} from "@/lib/formatters";
import {
  finishedPulpCategory,
  type StockCatalogKind,
} from "@/lib/inventory/catalog";
import { isFinishedPulpCategory } from "@/lib/inventory/finished-pulp";
import {
  defaultFrozenShelfLifeMonths,
  frozenShelfLifeMonths,
} from "@/lib/inventory/shelf-life";
import { addDays } from "@/lib/inventory/validation";
import { productionBoardArea } from "@/lib/navigation";
import { ProductInputsFields } from "./product-inputs-fields";
import { PaymentAccountFields } from "./payment-account-fields";
import type {
  FinancialAccountOption,
  PaymentMethodOption,
} from "@/lib/finance/accounts";
import {
  externalDestinations,
  isFruitCategory,
  lotOperations,
  units,
  type ActionState,
  type CatalogEntity,
  type CatalogOptions,
  type CatalogRecord,
  type InventoryLot,
  type InventoryVariant,
  type Location,
  type LotOperation,
  type Unit,
} from "@/lib/inventory/types";

type FieldProps = {
  label: string;
  name: string;
  value?: string | number;
  hint?: string;
  required?: boolean;
  maxLength?: number;
  type?: string;
  children?: React.ReactNode;
  onChange?: (value: string) => void;
  max?: string;
  rows?: number;
  inputMode?: "decimal" | "numeric" | "text" | "tel";
  placeholder?: string;
  mask?: InputMask;
};
function Field({
  label,
  name,
  value = "",
  hint,
  required = false,
  maxLength = 120,
  type = "text",
  children,
  onChange,
  max,
  rows,
  inputMode,
  placeholder,
  mask,
}: FieldProps) {
  const id = useId();
  const [fieldValue, setFieldValue] = useState(() =>
    mask ? applyMask(mask, String(value)) : String(value),
  );
  const shared = {
    id,
    name,
    value: fieldValue,
    required,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    onChange: (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) => {
      const next = mask ? applyMask(mask, e.target.value) : e.target.value;
      setFieldValue(next);
      onChange?.(next);
    },
  };
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {children ? (
        <select {...shared}>{children}</select>
      ) : rows ? (
        <textarea {...shared} maxLength={maxLength} rows={rows} />
      ) : (
        <input
          {...shared}
          type={mask === "phone" ? "tel" : type}
          maxLength={mask ? maskMaxLength(mask) : maxLength}
          max={max}
          inputMode={mask ? maskInputMode(mask) : inputMode}
          placeholder={placeholder}
          autoCapitalize={
            mask === "cnpj" || mask === "cpfCnpj" ? "characters" : undefined
          }
          onBlur={
            mask === "money"
              ? () => {
                  const next = maskMoneyBlur(fieldValue);
                  setFieldValue(next);
                  onChange?.(next);
                }
              : undefined
          }
        />
      )}{" "}
      {hint && <p id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}
function Result({ state }: { state: ActionState }) {
  return (
    <>
      {state.error && (
        <p role="alert" className="form-error">
          {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="form-success">
          {state.success}
          {state.lotId && (
            <Link
              className="text-link block mt-2"
              href={`/dashboard/lotes/${state.lotId}`}
            >
              Abrir o lote recebido
            </Link>
          )}
          {state.receiptId && (
            <Link className="text-link block mt-2" href="/dashboard/lotes">
              Consultar os lotes recebidos
            </Link>
          )}
          {state.productionId && (
            <Link
              className="text-link block mt-2"
              href={`/dashboard/producao?ordem=${state.productionId}`}
            >
              Abrir a produção iniciada
            </Link>
          )}
        </p>
      )}
    </>
  );
}
function SaveButton({
  pending,
  children,
  disabled = false,
}: {
  pending: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="btn btn-primary"
    >
      {pending ? "Salvando…" : children}
    </button>
  );
}
function useStockAction(
  serverAction: (previous: ActionState, data: FormData) => Promise<ActionState>,
  initialRequestId: string,
  onSuccess?: () => void,
) {
  const [operationId, setOperationId] = useState(initialRequestId);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, data: FormData) => {
      const result = await serverAction(previous, data);
      if (result.success) {
        setOperationId(crypto.randomUUID());
        onSuccess?.();
      }
      return result;
    },
    {},
  );
  return { state, action, pending, operationId };
}

export function CatalogForm({
  entity,
  record,
  options,
  skuSuggestion,
  cancelHref,
  productionOrder,
  presetCategory,
  presetProduct,
  catalogKind,
}: {
  entity: CatalogEntity;
  record?: CatalogRecord;
  options: CatalogOptions;
  skuSuggestion: string;
  cancelHref: string;
  productionOrder?: string;
  presetCategory?: string;
  presetProduct?: string;
  catalogKind?: StockCatalogKind;
}) {
  const [state, action, pending] = useActionState(saveCatalog, {});
  const [categorySelection, setCategorySelection] = useState<{
    id: string;
    formKey?: string;
  }>();
  const [variantLink, setVariantLink] = useState<"category" | "product">(
    record?.category_id ? "category" : "product",
  );
  const [hasVariantsChoice, setHasVariantsChoice] = useState<boolean | null>(
    null,
  );
  const productInputsValue = JSON.stringify(
    (options.productInputs ?? [])
      .filter((item) => item.product_id === record?.id)
      .map((item) => ({
        variant_id: item.variant_id,
        input_variant_id: item.input_variant_id,
        quantity_per_unit: Number(item.quantity_per_unit),
      }))
      .sort((left, right) =>
        `${left.variant_id ?? ""}:${left.input_variant_id}`.localeCompare(
          `${right.variant_id ?? ""}:${right.input_variant_id}`,
        ),
      ),
  );
  const selectedCategory =
    categorySelection?.formKey === state.successId && categorySelection
      ? categorySelection.id
      : (state.values?.category_id ?? record?.category_id ?? presetCategory);
  const isFinishedPulp =
    catalogKind === "product" ||
    options.categories.some(
      (category) =>
        category.id === selectedCategory &&
        isFinishedPulpCategory(category.name),
    );
  const simpleStockItem = catalogKind === "item" || catalogKind === "packaging";
  const storedShelfLifeMonths = record ? frozenShelfLifeMonths(record) : null;
  const shelfLifeValue =
    state.values?.frozen_shelf_life_months ??
    (storedShelfLifeMonths
      ? String(storedShelfLifeMonths)
      : isFinishedPulp
        ? String(defaultFrozenShelfLifeMonths)
        : "");
  const hasVariantsValue = isFinishedPulp
    ? "true"
    : simpleStockItem
      ? String(record?.has_variants ?? false)
      : (state.values?.has_variants ??
        String(
          record?.has_variants ??
            (productionOrder && presetCategory ? "true" : "false"),
        ));
  const hasVariants = isFinishedPulp
    ? true
    : simpleStockItem
      ? Boolean(record?.has_variants)
      : (hasVariantsChoice ?? hasVariantsValue === "true");
  const v = (key: string, fallback = "") => {
    const raw = state.values?.[key] ?? String(record?.[key] ?? fallback);
    if (key === "cnpj") return formatCnpj(raw);
    if (key === "document") return formatCpfCnpj(raw);
    if (key === "phone") return formatPhone(raw);
    return raw;
  };
  const initialValues = record
    ? Object.fromEntries(
        [
          "name",
          "active",
          "category_id",
          "requires_expiry",
          "has_variants",
          "frozen_shelf_life_months",
          "product_id",
          "category_id",
          "sku",
          "unit_weight_kg",
          "cnpj",
          "phone",
          "contact_name",
          "address",
          "document",
          "email",
          "notes",
          "description",
          "kind",
          "institution",
          "pix_key",
          "default_account_id",
        ].map((key) => [
          key,
          key === "frozen_shelf_life_months"
            ? shelfLifeValue
            : key === "has_variants"
              ? hasVariantsValue
              : key === "cnpj"
                ? formatCnpj(String(record[key] ?? ""))
                : key === "document"
                  ? formatCpfCnpj(String(record[key] ?? ""))
                  : key === "phone"
                    ? formatPhone(String(record[key] ?? ""))
                    : String(record[key] ?? ""),
        ]),
      )
    : undefined;
  if (initialValues && entity === "products")
    initialValues.product_inputs = productInputsValue;
  return (
    <EditForm
      key={state.successId ?? "initial"}
      action={action}
      className="inventory-form"
      initialValues={initialValues}
      pending={pending}
      alwaysShowSave
      saveLabel={record ? "Salvar alterações" : "Salvar cadastro"}
      cancel={
        <Link href={cancelHref} className="btn btn-secondary">
          Fechar formulário
        </Link>
      }
    >
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="id" value={record?.id ?? ""} />
      <fieldset disabled={pending}>
        <legend className="sr-only">Dados do cadastro</legend>
        <div className="form-grid">
          <Field
            label="Nome"
            name="name"
            required
            maxLength={
              entity === "products" ||
              entity === "suppliers" ||
              entity === "customers" ||
              entity === "financial_accounts"
                ? 120
                : 80
            }
            value={v("name")}
            hint={
              entity === "variants"
                ? "Ex.: padrão, pacote de 500 g ou embalagem de 1 kg."
                : catalogKind === "packaging"
                  ? "Ex.: Pacotes de 100g, caixa de papelão ou sacola."
                  : catalogKind === "product"
                    ? "Ex.: Polpa Goiaba ou Polpa Maracujá."
                    : catalogKind === "item"
                      ? "Ex.: Fruta Goiaba, Fruta Maracujá ou outro insumo."
                      : undefined
            }
          />
          {entity === "products" && (
            <>
              {catalogKind === "product" && presetCategory ? (
                <>
                  <input
                    type="hidden"
                    name="category_id"
                    value={v("category_id", presetCategory)}
                  />
                  <p className="muted text-sm">
                    Categoria: Polpas prontas. Este cadastro é só para o que a
                    fábrica produz.
                  </p>
                </>
              ) : (
                <Field
                  label="Categoria"
                  name="category_id"
                  required
                  value={v("category_id", presetCategory)}
                  onChange={(id) =>
                    setCategorySelection({ id, formKey: state.successId })
                  }
                >
                  <option value="">Selecione</option>
                  {options.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {!c.active ? " (arquivada)" : ""}
                    </option>
                  ))}
                </Field>
              )}
              <Field
                label="Exige validade no recebimento?"
                name="requires_expiry"
                value={v(
                  "requires_expiry",
                  catalogKind === "packaging" ? "false" : "true",
                )}
              >
                <option value="true">Sim</option>
                <option value="false">Não</option>
              </Field>
              {isFinishedPulp ? (
                <>
                  <input type="hidden" name="has_variants" value="true" />
                  <p className="muted text-sm">
                    Polpas prontas saem em Pacote 100g (0,1 kg). A embalagem é
                    aplicada automaticamente no cadastro e no registro da
                    produção.
                  </p>
                </>
              ) : simpleStockItem ? (
                <>
                  <input
                    type="hidden"
                    name="has_variants"
                    value={hasVariants ? "true" : "false"}
                  />
                  <p className="muted text-sm">
                    {catalogKind === "packaging"
                      ? "A embalagem entra no estoque por unidade e pode ser usada na ficha técnica das polpas."
                      : "O item entra direto no estoque, sem tamanhos separados."}
                  </p>
                </>
              ) : (
                <Field
                  key="has-variants-item"
                  label="Possui tamanhos ou embalagens separados?"
                  name="has_variants"
                  value={hasVariantsValue}
                  onChange={(value) => setHasVariantsChoice(value === "true")}
                  hint="Use Não para frutas, toucas, uniformes e itens recebidos diretamente. Use Sim quando cada tamanho ou embalagem precisa de saldo próprio, como polpa de 500 g e 1 kg."
                >
                  <option value="false">Não, entrada direta</option>
                  <option value="true">Sim, controlar separadamente</option>
                </Field>
              )}
              {isFinishedPulp && (
                <Field
                  key={`shelf-life-${selectedCategory ?? "none"}`}
                  label="Prazo de validade da polpa congelada (meses)"
                  name="frozen_shelf_life_months"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={String(defaultFrozenShelfLifeMonths)}
                  value={shelfLifeValue}
                  hint="Informe o prazo validado para esta polpa. A validade de cada lote será calculada a partir do dia da produção."
                />
              )}
            </>
          )}
          {entity === "variants" && (
            <>
              <Field
                label="Vincular a"
                name="link_scope"
                value={variantLink}
                onChange={(value) =>
                  setVariantLink(value === "category" ? "category" : "product")
                }
                hint="Polpas prontas já usam Pacote 100g. Vincule à categoria só se a fábrica passar a produzir outro tamanho para todos os itens."
              >
                <option value="category">Categoria</option>
                <option value="product">Item específico</option>
              </Field>
              {variantLink === "category" ? (
                <Field
                  label="Categoria"
                  name="category_id"
                  required
                  value={v("category_id")}
                >
                  <option value="">Selecione</option>
                  {options.categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                      {!category.active ? " (arquivada)" : ""}
                    </option>
                  ))}
                </Field>
              ) : (
                <Field
                  label="Produto principal"
                  name="product_id"
                  required
                  value={v("product_id", presetProduct)}
                >
                  <option value="">Selecione</option>
                  {options.products
                    .filter((p) => p.has_variants)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {!p.active ? " (arquivado)" : ""}
                      </option>
                    ))}
                </Field>
              )}
              <Field
                label="SKU"
                name="sku"
                required
                maxLength={40}
                value={v("sku", skuSuggestion)}
                hint="Sugestão editável. Use letras, números, ponto, traço ou sublinhado."
              />
              <Field
                label="Peso de uma unidade (kg)"
                name="unit_weight_kg"
                inputMode="decimal"
                value={v("unit_weight_kg")}
                hint="Opcional. Ex.: 0,5 para uma embalagem de 500 g. Não estime o peso de frutas."
              />
            </>
          )}
          {entity === "suppliers" && (
            <>
              <Field
                label="CNPJ"
                name="cnpj"
                mask="cnpj"
                value={v("cnpj")}
                placeholder="00.000.000/0000-00"
                hint="Opcional. A máscara é aplicada enquanto você digita."
              />
              <Field
                label="Telefone"
                name="phone"
                type="tel"
                mask="phone"
                value={v("phone")}
                placeholder="(00) 00000-0000"
              />
              <Field
                label="Pessoa de contato"
                name="contact_name"
                value={v("contact_name")}
              />
              <Field
                label="Endereço"
                name="address"
                maxLength={240}
                value={v("address")}
              />
            </>
          )}
          {entity === "customers" && (
            <>
              <Field
                label="CPF ou CNPJ"
                name="document"
                mask="cpfCnpj"
                value={v("document")}
                placeholder="000.000.000-00 ou 00.000.000/0000-00"
                hint="Opcional. A máscara é aplicada enquanto você digita."
              />
              <Field
                label="Telefone"
                name="phone"
                type="tel"
                mask="phone"
                value={v("phone")}
                placeholder="(00) 00000-0000"
              />
              <Field
                label="E-mail"
                name="email"
                type="email"
                maxLength={254}
                value={v("email")}
              />
              <Field
                label="Observações"
                name="notes"
                maxLength={240}
                value={v("notes")}
              />
            </>
          )}
          {entity === "financial_accounts" && (
            <>
              <Field
                label="Tipo"
                name="kind"
                required
                value={v("kind", "bank")}
              >
                <option value="bank">Banco</option>
                <option value="cash">Dinheiro / Caixa</option>
                <option value="wallet">Carteira digital</option>
              </Field>
              <Field
                label="Instituição / banco"
                name="institution"
                maxLength={120}
                value={v("institution")}
                hint="Opcional. Ex.: Nubank, Itaú ou Mercado Pago."
              />
              <Field
                label="Chave Pix"
                name="pix_key"
                maxLength={120}
                value={v("pix_key")}
                hint="Opcional."
              />
              <Field
                label="Observações"
                name="notes"
                maxLength={240}
                value={v("notes")}
              />
            </>
          )}
          {entity === "payment_methods" && (
            <>
              <Field label="Tipo" name="kind" required value={v("kind", "pix")}>
                <option value="pix">Pix</option>
                <option value="cash">Dinheiro</option>
                <option value="debit">Cartão de débito</option>
                <option value="credit">Cartão de crédito</option>
                <option value="boleto">Boleto</option>
                <option value="transfer">Transferência</option>
                <option value="other">Outro</option>
              </Field>
              <Field
                label="Conta / banco padrão"
                name="default_account_id"
                value={v("default_account_id")}
                hint="Opcional. Pré-seleciona esta conta no recebimento, no despacho e na baixa."
              >
                <option value="">Sem conta padrão</option>
                {(options.accounts ?? []).map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                    {!account.active ? " (arquivada)" : ""}
                  </option>
                ))}
              </Field>
              <Field
                label="Observações"
                name="notes"
                maxLength={240}
                value={v("notes")}
              />
            </>
          )}
          {entity === "locations" && (
            <Field
              label="Descrição"
              name="description"
              maxLength={240}
              value={v("description")}
            />
          )}
          <Field
            label="Situação do cadastro"
            name="active"
            value={v("active", "true")}
            hint={
              entity === "customers"
                ? "Arquivar impede novos despachos e preserva todo o histórico."
                : entity === "financial_accounts" ||
                    entity === "payment_methods"
                  ? "Arquivar impede novos pagamentos com este cadastro e preserva o histórico."
                  : "Arquivar impede novos recebimentos e preserva todo o histórico."
            }
          >
            <option value="true">Ativo</option>
            <option value="false">Arquivado</option>
          </Field>
          <Field
            label="Motivo do registro ou alteração (opcional)"
            name="reason"
            maxLength={240}
            value={state.values?.reason ?? ""}
          />
        </div>
        {entity === "products" &&
          catalogKind !== "item" &&
          catalogKind !== "packaging" && (
            <ProductInputsFields
              productId={record?.id}
              hasVariants={hasVariants}
              singlePackage={isFinishedPulp}
              variants={options.variants}
              inputs={options.productInputs ?? []}
              disabled={pending}
            />
          )}
      </fieldset>
      <Result state={state} />
      {productionOrder && state.success && (
        <div className="flex flex-wrap gap-2">
          <Link
            href={`${productionBoardArea.href}?finalizar=${productionOrder}`}
            prefetch={false}
            className="btn btn-secondary"
          >
            Voltar à finalização
          </Link>
        </div>
      )}
    </EditForm>
  );
}

type ReceiptDraft = {
  key: string;
  variant_id: string;
  location_id: string;
  supplier_lot: string;
  code: string;
  manufactured_on: string;
  expires_on: string;
  unit: Unit;
  quantity: string;
  net_weight_kg: string;
  total_cost: string;
  paid: boolean;
  paid_on: string;
  payment_method: string;
  account_id: string;
  due_on: string;
  payment_notes: string;
  inspection_notes: string;
  inspection_photo_ids: string[];
  photoUploading: boolean;
};
function blankReceiptItem(key: string, today = ""): ReceiptDraft {
  return {
    key,
    variant_id: "",
    location_id: "",
    supplier_lot: "",
    code: "",
    manufactured_on: "",
    expires_on: "",
    unit: "kg",
    quantity: "",
    net_weight_kg: "",
    total_cost: "",
    paid: true,
    paid_on: today,
    payment_method: "",
    account_id: "",
    due_on: "",
    payment_notes: "",
    inspection_notes: "",
    inspection_photo_ids: [],
    photoUploading: false,
  };
}

type ReceiptStep = "delivery" | "items" | "review";

function receiptQuantityLabel(raw: string, unit: Unit) {
  const value = Number(raw.trim().replace(",", "."));
  if (!raw.trim() || !Number.isFinite(value)) return "Quantidade não informada";
  return quantityInWords(value, unit);
}

function validReceiptAmount(raw: string, decimals: number, allowZero = false) {
  const normalized = raw.trim().replace(",", ".");
  if (!new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`).test(normalized))
    return false;
  const value = Number(normalized);
  return value <= 999999999 && (allowZero ? value >= 0 : value > 0);
}

function validReceiptMoney(raw: string, allowZero = false) {
  const value = parseMoney(raw);
  return value !== null && (allowZero ? value >= 0 : value > 0);
}

function receiptMoneyValue(raw: string) {
  return parseMoney(raw) ?? Number.NaN;
}

function suggestedExpiry(receivedAt: string) {
  const date = receivedAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const parsed = new Date(`${date}T12:00:00Z`);
  if (
    !Number.isFinite(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== date
  )
    return "";
  return addDays(date, 5);
}

function ReceiptStepButton({
  id,
  number,
  title,
  description,
  open,
  complete,
  locked = false,
  onClick,
}: {
  id: ReceiptStep;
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

export function ReceiptForm({
  options,
  requestId,
  now,
  today,
  paymentMethods = [],
  accounts = [],
}: {
  options: CatalogOptions;
  requestId: string;
  now: string;
  today: string;
  paymentMethods?: PaymentMethodOption[];
  accounts?: FinancialAccountOption[];
}) {
  const router = useRouter();
  const [items, setItems] = useState<ReceiptDraft[]>([
    blankReceiptItem("item-1", today),
  ]);
  const manuallyEditedExpiry = useRef(new Set<string>());
  const [supplierId, setSupplierId] = useState("");
  const [reference, setReference] = useState("");
  const [invoicePhotoId, setInvoicePhotoId] = useState("");
  const [invoiceUploading, setInvoiceUploading] = useState(false);
  const [pendingInvoiceNumber, setPendingInvoiceNumber] = useState("");
  const [receivedAt, setReceivedAt] = useState(now);
  const [currentTimestamp, setCurrentTimestamp] = useState(() =>
    new Date(`${now}:00-03:00`).valueOf(),
  );
  useEffect(() => {
    const timer = window.setInterval(
      () => setCurrentTimestamp(Date.now()),
      30_000,
    );
    return () => window.clearInterval(timer);
  }, []);
  const [activeStep, setActiveStep] = useState<ReceiptStep | null>(null);
  const [expandedItemKey, setExpandedItemKey] = useState<string | null>(
    "item-1",
  );
  const [pickerTarget, setPickerTarget] = useState<
    { kind: "item"; index: number } | { kind: "supplier" } | null
  >(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDrag, setPickerDrag] = useState(0);
  const [pickerDragging, setPickerDragging] = useState(false);
  const pickerDragStart = useRef<number | null>(null);
  const pickerContentTouchStart = useRef<number | null>(null);
  const pickerCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closePicker = () => {
    if (pickerCloseTimer.current) clearTimeout(pickerCloseTimer.current);
    setPickerOpen(false);
    setPickerDrag(0);
    pickerCloseTimer.current = setTimeout(() => {
      setPickerTarget(null);
      setPickerStep("choice");
    }, 280);
  };
  const [pickerStep, setPickerStep] = useState<"choice" | "existing" | "new">(
    "choice",
  );
  const [productState, productAction, productPending] = useActionState(
    async (previous: ActionState, data: FormData) => {
      const result = await saveCatalog(previous, data);
      if (result.success) {
        router.refresh();
        setPickerStep("existing");
      }
      return result;
    },
    {},
  );
  const [supplierState, supplierAction, supplierPending] = useActionState(
    async (previous: ActionState, data: FormData) => {
      const result = await saveCatalog(previous, data);
      if (result.success && result.catalogId) {
        setSupplierId(result.catalogId);
        router.refresh();
        closePicker();
      }
      return result;
    },
    {},
  );
  const { state, action, pending, operationId } = useStockAction(
    receiveDelivery,
    requestId,
    () => {
      manuallyEditedExpiry.current.clear();
      setItems([blankReceiptItem("item-1", today)]);
      setSupplierId("");
      setReference("");
      setInvoicePhotoId("");
      setInvoiceUploading(false);
      setPendingInvoiceNumber("");
      setReceivedAt(now);
      setActiveStep(null);
      setExpandedItemKey("item-1");
    },
  );
  const successNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.successId)
      successNotice.current?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      });
  }, [state.successId]);
  const v = (key: string, fallback = "") => state.values?.[key] ?? fallback;
  const receivable = options.variants.filter(
    (item) =>
      item.active &&
      item.product_active &&
      item.category_active &&
      item.category_name.trim().toLowerCase() !==
        finishedPulpCategory.toLowerCase() &&
      ((item.has_variants && !item.is_default) ||
        (!item.has_variants && item.is_default)),
  );
  const suppliers = options.suppliers.filter((item) => item.active);
  const locations = options.locations.filter((item) => item.active);
  const deliveryComplete =
    Boolean(supplierId) &&
    reference.trim().length > 0 &&
    reference.trim().length <= 80 &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(receivedAt) &&
    Number.isFinite(new Date(`${receivedAt}:00-03:00`).valueOf()) &&
    new Date(`${receivedAt}:00-03:00`).valueOf() <= currentTimestamp &&
    !invoiceUploading &&
    !pendingInvoiceNumber;
  const itemComplete = (item: ReceiptDraft) => {
    const variant = receivable.find((option) => option.id === item.variant_id);
    const quantity = Number(item.quantity.trim().replace(",", "."));
    return (
      Boolean(variant && item.location_id) &&
      validReceiptAmount(item.quantity, 3) &&
      (!["un", "pct", "cx"].includes(item.unit) ||
        Number.isInteger(quantity)) &&
      validReceiptMoney(item.total_cost, true) &&
      (item.paid
        ? Boolean(item.paid_on) && item.paid_on <= today
        : Boolean(item.due_on)) &&
      item.payment_method.trim().length <= 80 &&
      item.payment_notes.trim().length <= 240 &&
      (!item.net_weight_kg || validReceiptAmount(item.net_weight_kg, 6)) &&
      item.inspection_notes.trim().length >= 3 &&
      item.inspection_photo_ids.length > 0 &&
      !item.photoUploading &&
      (!item.manufactured_on ||
        (item.manufactured_on <= today &&
          item.manufactured_on <= receivedAt.slice(0, 10))) &&
      (!variant?.requires_expiry ||
        (Boolean(item.expires_on) &&
          item.expires_on >= today &&
          item.expires_on >= receivedAt.slice(0, 10)))
    );
  };
  const itemsComplete = items.length > 0 && items.every(itemComplete);
  const canSubmit = deliveryComplete && itemsComplete && locations.length > 0;
  const previousDeliveryComplete = useRef(false);
  const previousItemsComplete = useRef(false);
  const toggleStep = (step: ReceiptStep) =>
    setActiveStep((current) => (current === step ? null : step));
  const addItem = () => {
    const key = crypto.randomUUID();
    setItems((current) => [...current, blankReceiptItem(key, today)]);
    setExpandedItemKey(key);
  };
  const removeItem = (index: number) => {
    manuallyEditedExpiry.current.delete(items[index].key);
    const remaining = items.filter((_, itemIndex) => itemIndex !== index);
    if (expandedItemKey === items[index].key)
      setExpandedItemKey(
        remaining[Math.min(index, remaining.length - 1)]?.key ?? null,
      );
    setItems(remaining);
  };
  useEffect(() => {
    if (pickerTarget) return;
    const justCompleted = !previousDeliveryComplete.current && deliveryComplete;
    previousDeliveryComplete.current = deliveryComplete;
    if (
      justCompleted &&
      activeStep === "delivery" &&
      !document.activeElement?.matches("input, textarea")
    )
      setActiveStep("items");
  }, [deliveryComplete, activeStep, pickerTarget]);
  useEffect(() => {
    if (pickerTarget) return;
    const justCompleted = !previousItemsComplete.current && itemsComplete;
    previousItemsComplete.current = itemsComplete;
    if (
      justCompleted &&
      activeStep === "items" &&
      !document.activeElement?.matches("input, textarea")
    )
      setActiveStep("review");
  }, [itemsComplete, activeStep, pickerTarget]);
  const selectedSupplier = suppliers.find((item) => item.id === supplierId);
  const changeItem = <K extends keyof ReceiptDraft>(
    index: number,
    key: K,
    value: ReceiptDraft[K],
  ) => {
    if (key === "expires_on" && items[index])
      manuallyEditedExpiry.current.add(items[index].key);
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item,
      ),
    );
  };
  const chooseItem = (index: number, variantId: string) => {
    const variant = receivable.find((item) => item.id === variantId);
    if (items[index] && items[index].variant_id !== variantId)
      manuallyEditedExpiry.current.delete(items[index].key);
    const preferredLocation = variant
      ? locations.find((location) => {
          const locationName = location.name.toLocaleLowerCase("pt-BR");
          if (isFruitCategory(variant.category_name))
            return locationName === "estoque de frutas";
          if (variant.category_name === "Polpas prontas")
            return locationName === "freezer 1";
          return locationName === "estoque de insumos";
        })
      : undefined;
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index && item.variant_id !== variantId
          ? {
              ...item,
              variant_id: variantId,
              location_id: item.location_id || preferredLocation?.id || "",
              expires_on: variant?.requires_expiry
                ? suggestedExpiry(receivedAt)
                : "",
            }
          : item,
      ),
    );
  };
  const changeReceivedAt = (value: string) => {
    setReceivedAt(value);
    const expiry = suggestedExpiry(value);
    setItems((current) =>
      current.map((item) => {
        const variant = receivable.find(
          (option) => option.id === item.variant_id,
        );
        return variant?.requires_expiry &&
          !manuallyEditedExpiry.current.has(item.key)
          ? { ...item, expires_on: expiry }
          : item;
      }),
    );
  };
  const openPicker = (
    target: { kind: "item"; index: number } | { kind: "supplier" },
  ) => {
    if (pickerCloseTimer.current) clearTimeout(pickerCloseTimer.current);
    setPickerTarget(target);
    setPickerOpen(false);
    setPickerStep("choice");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setPickerOpen(true)),
    );
  };
  const overlay = useRef<HTMLDivElement>(null);
  useOverlayFocus(overlay, Boolean(pickerTarget));
  useEffect(() => {
    if (!pickerTarget) return;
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
  }, [pickerTarget]);
  useEffect(
    () => () => {
      if (pickerCloseTimer.current) clearTimeout(pickerCloseTimer.current);
    },
    [],
  );
  const totalCost = items.reduce((total, item) => {
    const value = receiptMoneyValue(item.total_cost);
    return total + (Number.isFinite(value) ? value : 0);
  }, 0);
  return (
    <>
      {state.success && (
        <p ref={successNotice} role="status" className="form-success">
          {state.success}
        </p>
      )}
      <form action={action} className="inventory-form receipt-form">
        <input type="hidden" name="request_id" value={operationId} />
        <input type="hidden" name="items" value={JSON.stringify(items)} />
        <input type="hidden" name="supplier_id" value={supplierId} />
        <input type="hidden" name="invoice_photo_id" value={invoicePhotoId} />
        <section
          className={`receipt-step${activeStep === "delivery" ? " is-open" : ""}`}
        >
          <ReceiptStepButton
            id="delivery"
            number={1}
            title="Dados da entrega"
            description="Fornecedor, documento e data do recebimento"
            open={activeStep === "delivery"}
            complete={deliveryComplete}
            onClick={() => toggleStep("delivery")}
          />
          <div
            id="receipt-step-delivery-content"
            className="receipt-step-content"
            role="region"
            aria-labelledby="receipt-step-delivery"
            aria-hidden={activeStep !== "delivery"}
            inert={activeStep !== "delivery"}
            onBlurCapture={(event) => {
              if (
                deliveryComplete &&
                !pickerTarget &&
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
                <legend className="sr-only">Dados da entrega</legend>
                <div className="form-grid">
                  <div className="field receipt-picker-field">
                    <span className="field-label">Fornecedor *</span>
                    <div className="receipt-picker-value">
                      <div>
                        <strong>
                          {selectedSupplier?.name ||
                            (supplierId && supplierState.catalogName) ||
                            "Nenhum fornecedor selecionado"}
                        </strong>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary receipt-picker-trigger"
                        onClick={() => openPicker({ kind: "supplier" })}
                      >
                        {supplierId
                          ? "Trocar fornecedor"
                          : "＋ Adicionar fornecedor"}
                      </button>
                    </div>
                  </div>
                  <div className="field receipt-invoice-field">
                    <label htmlFor="receipt-reference">
                      Nota fiscal ou referência
                      <span aria-hidden="true"> *</span>
                    </label>
                    <div className="receipt-invoice-row">
                      <input
                        id="receipt-reference"
                        name="reference"
                        required
                        maxLength={80}
                        value={reference}
                        onChange={(event) => setReference(event.target.value)}
                      />
                      <InvoicePhoto
                        key={operationId}
                        requestId={operationId}
                        photoId={invoicePhotoId}
                        reference={reference}
                        uploading={invoiceUploading}
                        pendingNumber={pendingInvoiceNumber}
                        onPhotoChange={(photoId, uploading) => {
                          setInvoicePhotoId(photoId);
                          setInvoiceUploading(uploading);
                        }}
                        onPendingNumber={setPendingInvoiceNumber}
                        onConfirmNumber={(value) => {
                          setReference(value);
                          setPendingInvoiceNumber("");
                        }}
                      />
                    </div>
                    <p>
                      Pode ser o número da nota, recibo ou outra identificação
                      da entrega. Digite o número ou tire uma foto para a
                      leitura automática.
                    </p>
                  </div>
                  <Field
                    label="Data e hora do recebimento"
                    name="received_at"
                    type="datetime-local"
                    required
                    key={`received-at-${operationId}`}
                    value={v("received_at", now)}
                    onChange={changeReceivedAt}
                    hint="Horário de Brasília."
                  />
                </div>
              </fieldset>
              <button
                type="button"
                className="btn btn-primary receipt-step-next"
                disabled={!deliveryComplete || pending}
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
          <ReceiptStepButton
            id="items"
            number={2}
            title="Itens recebidos"
            description={
              deliveryComplete
                ? "O que chegou, quantidade, local e conferência"
                : "Conclua os dados da entrega para abrir"
            }
            open={activeStep === "items"}
            complete={itemsComplete}
            locked={!deliveryComplete}
            onClick={() => toggleStep("items")}
          />
          <div
            id="receipt-step-items-content"
            className="receipt-step-content"
            role="region"
            aria-labelledby="receipt-step-items"
            aria-hidden={activeStep !== "items"}
            inert={activeStep !== "items"}
            onBlurCapture={(event) => {
              if (
                itemsComplete &&
                !pickerTarget &&
                !(
                  event.relatedTarget instanceof Element &&
                  event.relatedTarget.closest(
                    ".receipt-step-button, .receipt-item-heading, .receipt-add-item",
                  )
                ) &&
                !event.currentTarget.contains(event.relatedTarget)
              )
                setActiveStep("review");
            }}
          >
            <div className="receipt-step-inner">
              <div className="receipt-items">
                {items.map((item, index) => {
                  const selected = receivable.find(
                    (variant) => variant.id === item.variant_id,
                  );
                  const quantityValue = Number(item.quantity.replace(",", "."));
                  const costValue = receiptMoneyValue(item.total_cost);
                  const itemOpen = expandedItemKey === item.key;
                  const itemName = selected
                    ? `${selected.product_name}${selected.has_variants ? ` · ${selected.name}` : ""}`
                    : "Selecione o item recebido";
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
                            <small>{itemName}</small>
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
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-2 6h10l-.7 11H7.7L7 9Zm3 2v7m4-7v7" />
                            </svg>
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
                                Item recebido *
                              </span>
                              <div className="receipt-picker-value">
                                <div>
                                  <strong>
                                    {selected
                                      ? `${selected.product_name}${selected.has_variants ? ` · ${selected.name}` : ""}`
                                      : "Nenhum item selecionado"}
                                  </strong>
                                  {selected?.requires_expiry && (
                                    <small>Exige validade</small>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-secondary receipt-picker-trigger"
                                  onClick={() =>
                                    openPicker({ kind: "item", index })
                                  }
                                >
                                  {selected
                                    ? "Trocar item"
                                    : "＋ Adicionar item"}
                                </button>
                              </div>
                            </div>
                            <div className="field">
                              <label htmlFor={`${item.key}-location`}>
                                Local físico *
                              </label>
                              <select
                                id={`${item.key}-location`}
                                required
                                value={item.location_id}
                                onChange={(event) =>
                                  changeItem(
                                    index,
                                    "location_id",
                                    event.target.value,
                                  )
                                }
                              >
                                <option value="">Selecione</option>
                                {locations.map((location) => (
                                  <option key={location.id} value={location.id}>
                                    {location.name}
                                  </option>
                                ))}
                              </select>
                              <p>
                                É o lugar real onde este item ficará: estoque,
                                produção ou freezer.
                              </p>
                            </div>
                            <div className="field receipt-half">
                              <label htmlFor={`${item.key}-quantity`}>
                                Quantidade recebida *
                              </label>
                              <input
                                id={`${item.key}-quantity`}
                                required
                                inputMode="decimal"
                                value={item.quantity}
                                onChange={(event) =>
                                  changeItem(
                                    index,
                                    "quantity",
                                    event.target.value,
                                  )
                                }
                              />
                            </div>
                            <div className="field receipt-half">
                              <label htmlFor={`${item.key}-unit`}>
                                Unidade da compra *
                              </label>
                              <select
                                id={`${item.key}-unit`}
                                required
                                value={item.unit}
                                onChange={(event) =>
                                  changeItem(
                                    index,
                                    "unit",
                                    event.target.value as Unit,
                                  )
                                }
                              >
                                {Object.entries(units).map(([key, label]) => (
                                  <option key={key} value={key}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                              <p>
                                Use kg se comprou por peso ou un se contou as
                                peças.
                              </p>
                            </div>
                            <div className="field">
                              <label htmlFor={`${item.key}-cost`}>
                                Preço total deste item (R$) *
                              </label>
                              <input
                                id={`${item.key}-cost`}
                                required
                                inputMode="decimal"
                                placeholder="0,00"
                                value={item.total_cost}
                                onChange={(event) =>
                                  changeItem(
                                    index,
                                    "total_cost",
                                    applyMask("money", event.target.value),
                                  )
                                }
                                onBlur={(event) =>
                                  changeItem(
                                    index,
                                    "total_cost",
                                    maskMoneyBlur(event.target.value),
                                  )
                                }
                              />
                              <p>
                                Custo por {item.unit}:{" "}
                                {quantityValue > 0 && Number.isFinite(costValue)
                                  ? money(costValue / quantityValue, 6)
                                  : "calculado automaticamente"}
                              </p>
                            </div>
                            <div className="field receipt-payment">
                              <span
                                className="field-label"
                                id={`${item.key}-paid-label`}
                              >
                                Foi pago?
                              </span>
                              <div
                                className="receipt-payment-choices"
                                role="radiogroup"
                                aria-labelledby={`${item.key}-paid-label`}
                              >
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={item.paid}
                                  className={`receipt-payment-choice${item.paid ? " is-selected" : ""}`}
                                  onClick={() =>
                                    changeItem(index, "paid", true)
                                  }
                                >
                                  Sim (Já foi pago)
                                </button>
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={!item.paid}
                                  className={`receipt-payment-choice${!item.paid ? " is-selected is-open" : ""}`}
                                  onClick={() =>
                                    changeItem(index, "paid", false)
                                  }
                                >
                                  Não (A prazo)
                                </button>
                              </div>
                              {item.paid ? (
                                <div className="form-grid receipt-payment-grid">
                                  <div className="field">
                                    <label htmlFor={`${item.key}-paid-on`}>
                                      Data do pagamento
                                    </label>
                                    <input
                                      id={`${item.key}-paid-on`}
                                      type="date"
                                      max={today}
                                      value={item.paid_on}
                                      onChange={(event) =>
                                        changeItem(
                                          index,
                                          "paid_on",
                                          event.target.value,
                                        )
                                      }
                                    />
                                  </div>
                                  <PaymentAccountFields
                                    methods={paymentMethods}
                                    accounts={accounts}
                                    method={item.payment_method}
                                    accountId={item.account_id}
                                    methodFieldId={`${item.key}-payment-method`}
                                    accountFieldId={`${item.key}-account`}
                                    accountLabel="Conta / banco do pagamento"
                                    onMethodChange={(method, accountId) => {
                                      changeItem(
                                        index,
                                        "payment_method",
                                        method,
                                      );
                                      changeItem(
                                        index,
                                        "account_id",
                                        accountId,
                                      );
                                    }}
                                    onAccountChange={(accountId) =>
                                      changeItem(index, "account_id", accountId)
                                    }
                                  />
                                </div>
                              ) : (
                                <div className="form-grid receipt-payment-grid">
                                  <div className="field">
                                    <label htmlFor={`${item.key}-due-on`}>
                                      Data de vencimento *
                                    </label>
                                    <input
                                      id={`${item.key}-due-on`}
                                      type="date"
                                      required
                                      value={item.due_on}
                                      onChange={(event) =>
                                        changeItem(
                                          index,
                                          "due_on",
                                          event.target.value,
                                        )
                                      }
                                    />
                                  </div>
                                  <div className="field">
                                    <label
                                      htmlFor={`${item.key}-payment-notes`}
                                    >
                                      Condição / observação
                                    </label>
                                    <input
                                      id={`${item.key}-payment-notes`}
                                      maxLength={240}
                                      value={item.payment_notes}
                                      onChange={(event) =>
                                        changeItem(
                                          index,
                                          "payment_notes",
                                          event.target.value,
                                        )
                                      }
                                      placeholder="Ex.: 28 dias, boleto do fornecedor"
                                    />
                                  </div>
                                </div>
                              )}
                              <p>
                                O valor deste item entra no Financeiro ao
                                registrar o recebimento, já pago ou como conta
                                em aberto.
                              </p>
                            </div>
                            {selected?.requires_expiry && (
                              <div className="field">
                                <label htmlFor={`${item.key}-expires`}>
                                  Validade *
                                </label>
                                <input
                                  id={`${item.key}-expires`}
                                  type="date"
                                  min={today}
                                  required
                                  aria-describedby={`${item.key}-expires-hint`}
                                  value={item.expires_on}
                                  onChange={(event) =>
                                    changeItem(
                                      index,
                                      "expires_on",
                                      event.target.value,
                                    )
                                  }
                                />
                                <p id={`${item.key}-expires-hint`}>
                                  Sugerida para 5 dias após o recebimento.
                                  Confirme ou altere a data antes de registrar.
                                </p>
                              </div>
                            )}
                          </div>
                          <details className="receipt-more">
                            <summary>
                              <span>Mais informações do item</span>
                              <small>Opcional</small>
                            </summary>
                            <div className="form-grid receipt-more-grid">
                              <div className="field">
                                <label htmlFor={`${item.key}-weight`}>
                                  Peso líquido total (kg)
                                </label>
                                <input
                                  id={`${item.key}-weight`}
                                  inputMode="decimal"
                                  value={item.net_weight_kg}
                                  onChange={(event) =>
                                    changeItem(
                                      index,
                                      "net_weight_kg",
                                      event.target.value,
                                    )
                                  }
                                />
                                <p>
                                  Ao comprar por unidade, informe o peso real se
                                  houver pesagem.
                                </p>
                              </div>
                              <div className="field">
                                <label htmlFor={`${item.key}-supplier-lot`}>
                                  Lote do fornecedor
                                </label>
                                <input
                                  id={`${item.key}-supplier-lot`}
                                  maxLength={80}
                                  value={item.supplier_lot}
                                  onChange={(event) =>
                                    changeItem(
                                      index,
                                      "supplier_lot",
                                      event.target.value,
                                    )
                                  }
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`${item.key}-code`}>
                                  Lote interno
                                </label>
                                <input
                                  id={`${item.key}-code`}
                                  maxLength={80}
                                  value={item.code}
                                  onChange={(event) =>
                                    changeItem(
                                      index,
                                      "code",
                                      event.target.value,
                                    )
                                  }
                                />
                                <p>Em branco, o sistema gera o código.</p>
                              </div>
                              <div className="field">
                                <label htmlFor={`${item.key}-manufactured`}>
                                  Data de fabricação
                                </label>
                                <input
                                  id={`${item.key}-manufactured`}
                                  type="date"
                                  max={today}
                                  value={item.manufactured_on}
                                  onChange={(event) =>
                                    changeItem(
                                      index,
                                      "manufactured_on",
                                      event.target.value,
                                    )
                                  }
                                />
                              </div>
                            </div>
                          </details>
                          <div className="field receipt-notes">
                            <ReceiptPhoto
                              key={operationId}
                              requestId={operationId}
                              photoIds={item.inspection_photo_ids}
                              uploading={item.photoUploading}
                              onChange={(photoIds, uploading) =>
                                setItems((current) =>
                                  current.map((draft) =>
                                    draft.key === item.key
                                      ? {
                                          ...draft,
                                          inspection_photo_ids: photoIds,
                                          photoUploading: uploading,
                                        }
                                      : draft,
                                  ),
                                )
                              }
                            />
                            <label htmlFor={`${item.key}-inspection`}>
                              Conferência de qualidade *
                            </label>
                            <textarea
                              id={`${item.key}-inspection`}
                              rows={3}
                              maxLength={1000}
                              placeholder="Descreva brevemente."
                              required
                              value={item.inspection_notes}
                              onChange={(event) =>
                                changeItem(
                                  index,
                                  "inspection_notes",
                                  event.target.value,
                                )
                              }
                            />
                            <p>
                              Registre avarias, rejeições ou outras observações
                              reais.
                            </p>
                          </div>
                        </div>
                      </div>
                    </fieldset>
                  );
                })}
              </div>
              <div className="receipt-item-actions">
                <button
                  type="button"
                  className="btn btn-secondary receipt-add-item"
                  disabled={
                    pending || receivable.length === 0 || items.length >= 50
                  }
                  onClick={addItem}
                >
                  ＋ Adicionar outro item desta entrega
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!itemsComplete || pending}
                  onClick={() => setActiveStep("review")}
                >
                  Conferir recebimento
                </button>
              </div>
            </div>
          </div>
        </section>
        <section
          className={`receipt-step${activeStep === "review" ? " is-open" : ""}`}
        >
          <ReceiptStepButton
            id="review"
            number={3}
            title="Conferir e registrar"
            description={
              !deliveryComplete
                ? "Conclua os dados da entrega para abrir"
                : !itemsComplete
                  ? "Conclua os itens recebidos para abrir"
                  : "Revise o total antes de salvar"
            }
            open={activeStep === "review"}
            complete={Boolean(state.success && activeStep === "review")}
            locked={!deliveryComplete || !itemsComplete}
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
                  ? "Confira os dados da entrega e os itens. Você pode voltar a qualquer etapa para corrigir as informações."
                  : "Complete os dados da entrega e todos os itens antes de registrar o recebimento."}
              </p>
              <div className="receipt-summary" aria-live="polite">
                <span className="receipt-summary-count">
                  {items.length} {items.length === 1 ? "item" : "itens"}
                </span>
                <ol className="receipt-summary-items" role="list">
                  {items.map((item, index) => {
                    const selected = receivable.find(
                      (option) => option.id === item.variant_id,
                    );
                    const itemCost = receiptMoneyValue(item.total_cost);
                    return (
                      <li key={item.key} className="receipt-summary-item">
                        <div className="receipt-summary-item-details">
                          <span>Item {index + 1}</span>
                          <strong>
                            {selected
                              ? `${selected.product_name}${selected.has_variants ? ` · ${selected.name}` : ""}`
                              : "Item não selecionado"}
                          </strong>
                          <small>
                            {receiptQuantityLabel(item.quantity, item.unit)}
                            {" · "}
                            {item.paid
                              ? "Já foi pago"
                              : item.due_on
                                ? `A prazo · vence ${item.due_on.split("-").reverse().join("/")}`
                                : "A prazo"}
                          </small>
                        </div>
                        <div className="receipt-summary-item-cost">
                          <small>Valor do item</small>
                          <strong>
                            {validReceiptMoney(item.total_cost, true) &&
                            Number.isFinite(itemCost)
                              ? money(itemCost)
                              : "Valor não informado"}
                          </strong>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <div className="receipt-summary-total">
                  <span>Total da entrega</span>
                  <strong>{money(totalCost)}</strong>
                </div>
              </div>
              <div className="receipt-actions">
                <SaveButton pending={pending} disabled={!canSubmit}>
                  Registrar recebimento
                </SaveButton>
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

      {pickerTarget && (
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
            aria-labelledby="receipt-picker-title"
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
                <h2 id="receipt-picker-title">
                  {pickerTarget.kind === "item"
                    ? "Adicionar item"
                    : "Adicionar fornecedor"}
                </h2>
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

            {pickerStep === "choice" && (
              <div className="receipt-picker-choices">
                <button type="button" onClick={() => setPickerStep("existing")}>
                  <strong>Escolher um cadastro existente</strong>
                  <span>Usar o que já está cadastrado no sistema.</span>
                </button>
                <button type="button" onClick={() => setPickerStep("new")}>
                  <strong>
                    Cadastrar novo{" "}
                    {pickerTarget.kind === "item" ? "item" : "fornecedor"}
                  </strong>
                  <span>Criar agora, sem sair do recebimento.</span>
                </button>
              </div>
            )}

            {pickerStep === "existing" && (
              <div className="receipt-picker-existing">
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setPickerStep("choice")}
                >
                  ← Voltar
                </button>
                <div className="field">
                  {pickerTarget.kind === "item" && productState.success && (
                    <Result state={productState} />
                  )}
                  <label htmlFor="receipt-existing-picker">
                    {pickerTarget.kind === "item"
                      ? "Item cadastrado"
                      : "Fornecedor cadastrado"}
                  </label>
                  <select
                    id="receipt-existing-picker"
                    defaultValue=""
                    onChange={(event) => {
                      if (!event.target.value) return;
                      if (pickerTarget.kind === "item")
                        chooseItem(pickerTarget.index, event.target.value);
                      else setSupplierId(event.target.value);
                      closePicker();
                    }}
                  >
                    <option value="">Selecione</option>
                    {pickerTarget.kind === "item"
                      ? receivable.map((variant) => (
                          <option key={variant.id} value={variant.id}>
                            {variant.product_name}
                            {variant.has_variants ? ` · ${variant.name}` : ""}
                          </option>
                        ))
                      : suppliers.map((supplier) => (
                          <option key={supplier.id} value={supplier.id}>
                            {supplier.name}
                          </option>
                        ))}
                  </select>
                </div>
              </div>
            )}

            {pickerStep === "new" && pickerTarget.kind === "item" && (
              <form
                key={productState.successId ?? "new-receipt-item"}
                action={productAction}
                className="inventory-form receipt-picker-form"
              >
                <input type="hidden" name="entity" value="products" />
                <input type="hidden" name="active" value="true" />
                <input type="hidden" name="has_variants" value="false" />
                <input
                  type="hidden"
                  name="reason"
                  value="Cadastro durante recebimento"
                />
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setPickerStep("choice")}
                >
                  ← Voltar
                </button>
                <fieldset disabled={productPending}>
                  <div className="form-grid">
                    <Field label="Nome do item" name="name" required />
                    <Field label="Categoria" name="category_id" required>
                      <option value="">Selecione</option>
                      {options.categories
                        .filter(
                          (item) =>
                            item.active &&
                            item.name.trim().toLowerCase() !==
                              finishedPulpCategory.toLowerCase(),
                        )
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </Field>
                    <Field
                      label="Exige validade?"
                      name="requires_expiry"
                      value="false"
                    >
                      <option value="false">Não</option>
                      <option value="true">Sim</option>
                    </Field>
                  </div>
                </fieldset>
                <Result state={productState} />
                <SaveButton pending={productPending}>
                  Salvar e usar item
                </SaveButton>
              </form>
            )}

            {pickerStep === "new" && pickerTarget.kind === "supplier" && (
              <form
                key={supplierState.successId ?? "new-receipt-supplier"}
                action={supplierAction}
                className="inventory-form receipt-picker-form"
              >
                <input type="hidden" name="entity" value="suppliers" />
                <input type="hidden" name="active" value="true" />
                <input
                  type="hidden"
                  name="reason"
                  value="Cadastro durante recebimento"
                />
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setPickerStep("choice")}
                >
                  ← Voltar
                </button>
                <fieldset disabled={supplierPending}>
                  <div className="form-grid">
                    <Field label="Nome do fornecedor" name="name" required />
                    <Field
                      label="CNPJ"
                      name="cnpj"
                      mask="cnpj"
                      placeholder="00.000.000/0000-00"
                    />
                    <Field
                      label="Telefone"
                      name="phone"
                      type="tel"
                      mask="phone"
                      placeholder="(00) 00000-0000"
                    />
                    <Field label="Pessoa de contato" name="contact_name" />
                    <Field label="Endereço" name="address" maxLength={240} />
                  </div>
                </fieldset>
                <Result state={supplierState} />
                <SaveButton pending={supplierPending}>
                  Salvar e usar fornecedor
                </SaveButton>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}

export function MovementForm({
  lot,
  requestId,
  now,
  today,
  canSendToPreparation,
}: {
  lot: InventoryLot;
  requestId: string;
  now: string;
  today: string;
  canSendToPreparation: boolean;
}) {
  const { state, action, pending, operationId } = useStockAction(
    registerLotOperation,
    requestId,
  );
  const v = (key: string, fallback = "") => state.values?.[key] ?? fallback;
  const canDispatch = !lot.expires_on || lot.expires_on >= today;
  const fallbackKind = canDispatch ? "external_dispatch" : "loss";
  const [selectedKind, setKind] = useState<LotOperation>(
    canSendToPreparation ? "preparation" : fallbackKind,
  );
  const kind =
    (selectedKind === "preparation" && !canSendToPreparation) ||
    (selectedKind === "external_dispatch" && !canDispatch)
      ? fallbackKind
      : selectedKind;
  return (
    <form
      key={state.successId ?? "initial"}
      action={action}
      className="inventory-form"
    >
      <input
        type="hidden"
        name="request_id"
        value={v("request_id", operationId)}
      />
      <input type="hidden" name="lot_id" value={lot.id} />
      <fieldset disabled={pending || lot.quantity === 0}>
        <legend className="sr-only">Nova movimentação</legend>
        <div className="form-grid">
          <Field
            label="Tipo"
            name="kind"
            value={kind}
            onChange={(value) => setKind(value as LotOperation)}
          >
            {canSendToPreparation && (
              <option value="preparation">{lotOperations.preparation}</option>
            )}
            <option value="external_dispatch" disabled={!canDispatch}>
              {lotOperations.external_dispatch}
            </option>
            <option value="loss">{lotOperations.loss}</option>
          </Field>
          {kind !== "preparation" && (
            <>
              <Field
                label={`Quantidade (${lot.unit})`}
                name="quantity"
                required
                inputMode="decimal"
                value={v("quantity")}
              />
              <Field
                label="Data e hora operacional"
                name="operated_at"
                type="datetime-local"
                required
                value={v("operated_at", now)}
                hint="Horário de Brasília. Não pode anteceder o recebimento."
              />
            </>
          )}
          {kind === "external_dispatch" && (
            <Field
              key="external-destination"
              label="Destino da saída"
              name="reason"
              required
              value={v("reason")}
              hint="Use para itens que realmente deixaram a fábrica sem entrar na produção."
            >
              <option value="">Selecione</option>
              {Object.entries(externalDestinations).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </Field>
          )}
        </div>
      </fieldset>
      {kind === "preparation" && (
        <p className="muted text-sm">
          O lote inteiro vai para a coluna Preparação da Esteira de produção.
        </p>
      )}
      {kind === "loss" && (
        <p className="muted text-sm">
          O sistema registrará automaticamente como produto vencido ou perda
          operacional, conforme a validade atual do lote.
        </p>
      )}
      {!canDispatch && (
        <p className="muted text-sm">
          Este lote está vencido e só pode registrar perda ou descarte.
        </p>
      )}
      <Result state={state} />
      <SaveButton pending={pending} disabled={lot.quantity === 0}>
        {kind === "preparation"
          ? lotOperations.preparation
          : kind === "external_dispatch"
            ? "Registrar saída externa"
            : "Registrar perda / descarte"}
      </SaveButton>
    </form>
  );
}

export function CompleteProductionForm({
  productionId,
  requestId,
  now,
  variants,
  locations,
  terminalMode,
  onSuccess,
}: {
  productionId: string;
  requestId: string;
  now: string;
  variants: InventoryVariant[];
  locations: Location[];
  terminalMode?: {
    packageSizeG: 100 | 500;
    defaultVariantId: string;
  };
  onSuccess?: () => void;
}) {
  const { state, action, pending, operationId } = useStockAction(
    completeProduction,
    requestId,
    onSuccess,
  );
  const v = (key: string, fallback = "") => state.values?.[key] ?? fallback;
  const matchingVariants = terminalMode
    ? variants.filter(
        (variant) =>
          variant.unit_weight_kg !== null &&
          Math.abs(variant.unit_weight_kg - terminalMode.packageSizeG / 1000) <
            0.000001,
      )
    : variants;
  const visibleVariants = matchingVariants.length ? matchingVariants : variants;
  return (
    <form
      key={state.successId ?? "initial"}
      action={action}
      className="inventory-form"
    >
      <input
        type="hidden"
        name="request_id"
        value={v("request_id", operationId)}
      />
      <input type="hidden" name="production_id" value={productionId} />
      {terminalMode && (
        <div className="terminal-output-summary">
          <span>Gramatura definida</span>
          <strong>{terminalMode.packageSizeG} g por embalagem</strong>
        </div>
      )}
      <fieldset disabled={pending}>
        <legend className="sr-only">Produto final da produção</legend>
        <div className="form-grid">
          {terminalMode && (
            <div className="terminal-package-count">
              <Field
                label="Quantas embalagens foram produzidas?"
                name="quantity"
                required
                inputMode="numeric"
                value={v("quantity")}
                hint={`Conte somente as embalagens finalizadas de ${terminalMode.packageSizeG} g.`}
              />
            </div>
          )}
          {terminalMode?.defaultVariantId ? (
            <input
              type="hidden"
              name="variant_id"
              value={v("variant_id", terminalMode.defaultVariantId)}
            />
          ) : (
            <Field
              label="Polpa produzida"
              name="variant_id"
              required
              value={v("variant_id")}
            >
              <option value="">Selecione</option>
              {visibleVariants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.product_name}
                  {!variant.is_default ? ` · ${variant.name}` : ""}
                </option>
              ))}
            </Field>
          )}
          <Field
            label="Freezer de destino"
            name="location_id"
            required
            value={v("location_id")}
          >
            <option value="">Selecione</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </Field>
          {!terminalMode && (
            <Field
              label="Quantidade produzida"
              name="quantity"
              required
              inputMode="decimal"
              value={v("quantity")}
            />
          )}
          {terminalMode ? (
            <>
              <input type="hidden" name="unit" value="un" />
              <input type="hidden" name="net_weight_kg" value="" />
            </>
          ) : (
            <>
              <Field
                label="Unidade"
                name="unit"
                required
                value={v("unit", "un")}
              >
                {Object.entries(units).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Field>
              <Field
                label="Peso líquido total (kg)"
                name="net_weight_kg"
                inputMode="decimal"
                value={v("net_weight_kg")}
                hint="Opcional quando o peso já estiver definido na apresentação."
              />
            </>
          )}
          <Field
            label="Data e hora de finalização"
            name="completed_at"
            type="datetime-local"
            required
            value={v("completed_at", now)}
            hint="Horário de Brasília. Não pode anteceder o início da produção."
          />
          <Field
            label="Validade da polpa"
            name="expires_on"
            type="date"
            required
            value={v("expires_on")}
          />
          <Field
            label="Observações da produção"
            name="notes"
            rows={4}
            maxLength={1000}
            value={v("notes")}
            hint="Opcional. Registre ocorrências relevantes do processamento."
          />
        </div>
      </fieldset>
      <Result state={state} />
      <SaveButton pending={pending}>Finalizar produção</SaveButton>
    </form>
  );
}

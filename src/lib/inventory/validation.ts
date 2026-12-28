import {
  cnpjChars,
  formatPhone,
  isValidCnpj,
  isValidCpfCnpj,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
  parseMoney,
} from "../formatters";
import {
  units,
  type CatalogEntity,
  type Json,
  type SearchParams,
} from "./types";
export class ValidationError extends Error {}
export function textField(
  data: FormData,
  key: string,
  label: string,
  min: number,
  max: number,
) {
  const raw = data.get(key);
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.length < min || value.length > max)
    throw new ValidationError(
      `${label}: informe entre ${min} e ${max} caracteres.`,
    );
  return value;
}
export function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}
export function uuidField(data: FormData, key: string) {
  const value = data.get(key);
  if (!isUuid(value)) throw new ValidationError("Selecione uma opção válida.");
  return value;
}
export function decimalField(
  data: FormData,
  key: string,
  decimals = 3,
  allowZero = false,
  optional = false,
) {
  const raw = textField(
    data,
    key,
    "Quantidade / valor",
    optional ? 0 : 1,
    24,
  ).replace(",", ".");
  if (optional && !raw) return null;
  if (!new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`).test(raw))
    throw new ValidationError(
      `Informe até ${decimals} casas decimais, sem separador de milhar.`,
    );
  const value = Number(raw);
  if (
    !Number.isFinite(value) ||
    value > 999999999 ||
    (allowZero ? value < 0 : value <= 0)
  )
    throw new ValidationError(
      "Quantidade ou valor fora do intervalo permitido.",
    );
  return value;
}
export function moneyField(
  data: FormData,
  key: string,
  allowZero = false,
  optional = false,
) {
  const raw = textField(data, key, "Valor", optional ? 0 : 1, 24);
  if (optional && !raw) return null;
  const value = parseMoney(raw);
  if (value === null || (allowZero ? value < 0 : value <= 0))
    throw new ValidationError("Informe um valor em reais, como 1.234,56.");
  return value;
}
export function positiveIntegerField(
  data: FormData,
  key: string,
  label: string,
  max: number,
  optional = false,
) {
  const raw = data.get(key);
  if (optional && (raw === null || raw === "")) return null;
  const value =
    typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(value) || value < 1 || value > max)
    throw new ValidationError(
      `${label}: informe um número inteiro positivo dentro do limite.`,
    );
  return value;
}
export function nonNegativeIntegerField(
  data: FormData,
  key: string,
  label: string,
  max: number,
) {
  const raw = data.get(key);
  if (raw === null || raw === "") return 0;
  const value =
    typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(value) || value < 0 || value > max)
    throw new ValidationError(
      `${label}: informe um número inteiro maior ou igual a zero.`,
    );
  return value;
}
export function enumField<T extends string>(
  data: FormData,
  key: string,
  values: readonly T[],
): T {
  const value = data.get(key);
  if (typeof value !== "string" || !values.includes(value as T))
    throw new ValidationError("Selecione uma opção válida.");
  return value as T;
}
export function dateField(data: FormData, key: string, optional = false) {
  const value = textField(data, key, "Data", optional ? 0 : 10, 10);
  if (!value && optional) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1900)
    throw new ValidationError("Informe uma data válida.");
  const date = new Date(`${value}T12:00:00Z`);
  if (
    !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new ValidationError("Informe uma data válida.");
  return value;
}
export function businessDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function businessDateTime(now = new Date()) {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  return `${businessDate(now)}T${time}`;
}
export function operationalDateField(data: FormData, key: string) {
  const value = textField(data, key, "Data e hora", 16, 16);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
    throw new ValidationError("Informe data e hora válidas.");
  const dateData = new FormData();
  dateData.set("date", value.slice(0, 10));
  dateField(dateData, "date");
  if (Number(value.slice(11, 13)) > 23 || Number(value.slice(14)) > 59)
    throw new ValidationError("Horário inválido.");
  // Brasília's operational offset is UTC-3; the UI labels the timezone explicitly.
  const iso = `${value}:00-03:00`;
  if (new Date(iso).valueOf() > Date.now())
    throw new ValidationError("A data operacional não pode estar no futuro.");
  return iso;
}
export function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function catalogInput(entity: CatalogEntity, data: FormData): Json {
  const values: Record<string, Json> = {
    name: textField(
      data,
      "name",
      "Nome",
      2,
      entity === "products" ||
        entity === "suppliers" ||
        entity === "customers" ||
        entity === "financial_accounts"
        ? 120
        : 80,
    ),
    active: data.get("active") === "true",
  };
  if (entity === "products") {
    values.category_id = uuidField(data, "category_id");
    values.requires_expiry = data.get("requires_expiry") === "true";
    values.has_variants = data.get("has_variants") === "true";
    if (data.has("default_purchase_unit")) {
      const unit = String(data.get("default_purchase_unit") ?? "").trim();
      if (!unit) values.default_purchase_unit = null;
      else if (!Object.hasOwn(units, unit))
        throw new ValidationError("Selecione uma unidade de compra válida.");
      else values.default_purchase_unit = unit;
    }
    if (data.has("frozen_shelf_life_months"))
      values.frozen_shelf_life_months = positiveIntegerField(
        data,
        "frozen_shelf_life_months",
        "Prazo de validade",
        1200,
        true,
      );
    else if (data.has("frozen_shelf_life_days"))
      values.frozen_shelf_life_days = positiveIntegerField(
        data,
        "frozen_shelf_life_days",
        "Prazo de validade",
        32767,
        true,
      );
  }
  if (entity === "variants") {
    const categoryId = data.get("category_id");
    const productId = data.get("product_id");
    if (typeof categoryId === "string" && categoryId) {
      values.category_id = uuidField(data, "category_id");
      values.product_id = null;
    } else if (typeof productId === "string" && productId) {
      values.product_id = uuidField(data, "product_id");
      values.category_id = null;
    } else {
      throw new ValidationError(
        "Vincule a embalagem a uma categoria ou a um item.",
      );
    }
    const sku = textField(data, "sku", "SKU", 1, 40).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]*$/.test(sku))
      throw new ValidationError(
        "SKU: use letras, números, ponto, traço ou sublinhado.",
      );
    values.sku = sku;
    values.unit_weight_kg = decimalField(
      data,
      "unit_weight_kg",
      6,
      false,
      true,
    );
    if (
      typeof values.unit_weight_kg === "number" &&
      values.unit_weight_kg > 999999
    )
      throw new ValidationError("Peso unitário acima do limite.");
  }
  if (entity === "locations")
    values.description = textField(data, "description", "Descrição", 0, 240);
  if (entity === "suppliers") {
    const cnpj = cnpjChars(textField(data, "cnpj", "CNPJ", 0, 20));
    if (cnpj && !isValidCnpj(cnpj))
      throw new ValidationError("Confira o CNPJ informado.");
    values.cnpj = cnpj;
    const phone = textField(data, "phone", "Telefone", 0, 30);
    if (phone && !isValidPhone(phone))
      throw new ValidationError("Informe um telefone válido com DDD.");
    values.phone = phone ? formatPhone(phone) : "";
    values.address = textField(data, "address", "Endereço", 0, 240);
    values.contact_name = textField(data, "contact_name", "Contato", 0, 120);
  }
  if (entity === "customers") {
    const document = textField(data, "document", "CPF ou CNPJ", 0, 20)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (document && !isValidCpfCnpj(document))
      throw new ValidationError("Confira o CPF ou CNPJ informado.");
    values.document = document;
    const phone = textField(data, "phone", "Telefone", 0, 30);
    if (phone && !isValidPhone(phone))
      throw new ValidationError("Informe um telefone válido com DDD.");
    values.phone = phone ? formatPhone(phone) : "";
    const email = textField(data, "email", "E-mail", 0, 254);
    if (email && !isValidEmail(email))
      throw new ValidationError("Informe um e-mail válido.");
    values.email = email ? normalizeEmail(email) : "";
    values.notes = textField(data, "notes", "Observações", 0, 240);
  }
  if (entity === "financial_accounts") {
    const kind = textField(data, "kind", "Tipo", 1, 20);
    if (!["cash", "bank", "wallet"].includes(kind))
      throw new ValidationError("Escolha o tipo da conta.");
    values.kind = kind;
    values.institution = textField(data, "institution", "Instituição", 0, 120);
    values.pix_key = textField(data, "pix_key", "Chave Pix", 0, 120);
    values.notes = textField(data, "notes", "Observações", 0, 240);
  }
  if (entity === "payment_methods") {
    const kind = textField(data, "kind", "Tipo", 1, 20);
    if (
      ![
        "pix",
        "cash",
        "debit",
        "credit",
        "boleto",
        "transfer",
        "other",
      ].includes(kind)
    )
      throw new ValidationError("Escolha o tipo do método de pagamento.");
    values.kind = kind;
    const accountId = data.get("default_account_id");
    values.default_account_id =
      typeof accountId === "string" && accountId.trim()
        ? uuidField(data, "default_account_id")
        : null;
    values.notes = textField(data, "notes", "Observações", 0, 240);
  }
  return values;
}
export function productInputsFromForm(data: FormData): {
  variant_id: string | null;
  input_variant_id: string;
  quantity_per_unit: number;
}[] {
  const raw = data.get("product_inputs");
  if (raw === null || raw === "") return [];
  if (typeof raw !== "string")
    throw new ValidationError("Informe a ficha técnica de insumos.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError("Informe a ficha técnica de insumos.");
  }
  if (!Array.isArray(parsed) || parsed.length > 40)
    throw new ValidationError("A ficha técnica aceita no máximo 40 insumos.");
  const seen = new Set<string>();
  return parsed.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new ValidationError(
        "Cada insumo da ficha técnica precisa de item e quantidade.",
      );
    const row = item as Record<string, unknown>;
    const variantId =
      row.variant_id === null || row.variant_id === ""
        ? null
        : typeof row.variant_id === "string"
          ? row.variant_id
          : "";
    if (variantId !== null && !isUuid(variantId))
      throw new ValidationError(
        "Selecione um tamanho ou embalagem deste item.",
      );
    if (!isUuid(row.input_variant_id))
      throw new ValidationError("Selecione o item de insumo.");
    const quantityRaw =
      typeof row.quantity_per_unit === "number"
        ? String(row.quantity_per_unit)
        : typeof row.quantity_per_unit === "string"
          ? row.quantity_per_unit
          : "";
    const quantityData = new FormData();
    quantityData.set("quantity_per_unit", quantityRaw.replace(".", ","));
    const quantity = decimalField(quantityData, "quantity_per_unit");
    if (quantity === null)
      throw new ValidationError(
        "Informe a quantidade consumida por unidade produzida.",
      );
    const key = `${variantId ?? ""}:${row.input_variant_id}`;
    if (seen.has(key))
      throw new ValidationError(
        "Cada insumo pode aparecer uma vez na mesma ficha técnica.",
      );
    seen.add(key);
    return {
      variant_id: variantId,
      input_variant_id: row.input_variant_id,
      quantity_per_unit: quantity,
    };
  });
}
export function receiptInput(data: FormData) {
  const received = operationalDateField(data, "received_at");
  const manufactured = dateField(data, "manufactured_on", true);
  const expires = dateField(data, "expires_on", true);
  if (
    (expires &&
      (expires < businessDate() || expires < received.slice(0, 10))) ||
    (manufactured && manufactured > received.slice(0, 10))
  )
    throw new ValidationError("Confira fabricação, recebimento e validade.");
  const unit = enumField(
    data,
    "unit",
    Object.keys(units) as (keyof typeof units)[],
  );
  const quantity = decimalField(data, "quantity")!;
  if (["un", "pct", "cx"].includes(unit) && !Number.isInteger(quantity))
    throw new ValidationError(
      "Unidades, pacotes e caixas exigem quantidade inteira.",
    );
  const expiry_source = expires ? "internal" : "not_applicable";
  return {
    p_request_id: uuidField(data, "request_id"),
    p_data: {
      variant_id: uuidField(data, "variant_id"),
      location_id: uuidField(data, "location_id"),
      supplier_id: uuidField(data, "supplier_id"),
      code: textField(data, "code", "Lote interno", 0, 80).toUpperCase(),
      supplier_lot: textField(
        data,
        "supplier_lot",
        "Lote do fornecedor",
        0,
        80,
      ),
      reference: textField(data, "reference", "Documento", 1, 80),
      received_at: received,
      manufactured_on: manufactured,
      expires_on: expires,
      expiry_source,
      unit,
      quantity,
      net_weight_kg: decimalField(data, "net_weight_kg", 6, false, true),
      total_cost: moneyField(data, "total_cost", true)!,
      inspection_notes: textField(
        data,
        "inspection_notes",
        "Inspeção de qualidade",
        3,
        1000,
      ),
    },
  };
}

function objectText(
  value: Record<string, unknown>,
  key: string,
  label: string,
  min: number,
  max: number,
) {
  const raw = value[key];
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length < min || text.length > max)
    throw new ValidationError(
      `${label}: informe entre ${min} e ${max} caracteres.`,
    );
  return text;
}

function objectUuid(value: Record<string, unknown>, key: string) {
  const id = value[key];
  if (!isUuid(id)) throw new ValidationError("Selecione uma opção válida.");
  return id;
}

function objectMoney(
  value: Record<string, unknown>,
  key: string,
  allowZero = false,
  optional = false,
) {
  const rawValue = value[key];
  const raw =
    typeof rawValue === "string" || typeof rawValue === "number"
      ? String(rawValue).trim()
      : "";
  if (optional && !raw) return null;
  const parsed = parseMoney(raw);
  if (parsed === null || (allowZero ? parsed < 0 : parsed <= 0))
    throw new ValidationError("Informe um valor em reais, como 1.234,56.");
  return parsed;
}

function objectDecimal(
  value: Record<string, unknown>,
  key: string,
  decimals = 3,
  allowZero = false,
  optional = false,
) {
  const rawValue = value[key];
  const raw =
    typeof rawValue === "string" || typeof rawValue === "number"
      ? String(rawValue).trim().replace(",", ".")
      : "";
  if (optional && !raw) return null;
  if (!new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`).test(raw))
    throw new ValidationError(
      `Informe até ${decimals} casas decimais, sem separador de milhar.`,
    );
  const parsed = Number(raw);
  if (
    !Number.isFinite(parsed) ||
    parsed > 999999999 ||
    (allowZero ? parsed < 0 : parsed <= 0)
  )
    throw new ValidationError(
      "Quantidade ou valor fora do intervalo permitido.",
    );
  return parsed;
}

function objectDate(
  value: Record<string, unknown>,
  key: string,
  optional = false,
) {
  const text = objectText(value, key, "Data", optional ? 0 : 10, 10);
  if (!text && optional) return null;
  const holder = new FormData();
  holder.set("date", text);
  return dateField(holder, "date");
}

export function deliveryInput(data: FormData) {
  const received = operationalDateField(data, "received_at");
  let rawItems: unknown;
  try {
    rawItems = JSON.parse(textField(data, "items", "Itens", 2, 100000));
  } catch {
    throw new ValidationError("Confira os itens deste recebimento.");
  }
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50)
    throw new ValidationError("Informe de 1 a 50 itens por recebimento.");

  const items = rawItems.map((rawItem, index) => {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem))
      throw new ValidationError("Confira os itens deste recebimento.");
    const item = rawItem as Record<string, unknown>;
    if (
      !Array.isArray(item.inspection_photo_ids) ||
      item.inspection_photo_ids.length < 1 ||
      item.inspection_photo_ids.length > 10 ||
      !item.inspection_photo_ids.every(isUuid) ||
      new Set(item.inspection_photo_ids).size !==
        item.inspection_photo_ids.length
    )
      throw new ValidationError(
        `Adicione de 1 a 10 fotos de conferência ao item ${index + 1}.`,
      );
    const manufactured_on = objectDate(item, "manufactured_on", true);
    const expires_on = objectDate(item, "expires_on", true);
    if (
      (expires_on &&
        (expires_on < businessDate() || expires_on < received.slice(0, 10))) ||
      (manufactured_on && manufactured_on > received.slice(0, 10))
    )
      throw new ValidationError("Confira fabricação, recebimento e validade.");

    const unit = objectText(item, "unit", "Unidade", 1, 3);
    if (!Object.hasOwn(units, unit))
      throw new ValidationError("Selecione uma unidade válida.");
    const quantity = objectDecimal(item, "quantity")!;
    if (["un", "pct", "cx"].includes(unit) && !Number.isInteger(quantity))
      throw new ValidationError(
        "Unidades, pacotes e caixas exigem quantidade inteira.",
      );

    const expiry_source = expires_on ? "internal" : "not_applicable";
    const paid =
      item.paid !== false && item.paid !== "false" && item.paid !== "nao";
    const paid_on = paid
      ? (objectDate(item, "paid_on", true) ?? received.slice(0, 10))
      : null;
    const due_on = paid ? null : objectDate(item, "due_on");
    if (paid && paid_on && paid_on > businessDate())
      throw new ValidationError(
        `A data de pagamento do item ${index + 1} não pode ser futura.`,
      );
    if (!paid && !due_on)
      throw new ValidationError(
        `Informe o vencimento do item ${index + 1} pago a prazo.`,
      );
    const payment_method =
      typeof item.payment_method === "string" ? item.payment_method.trim() : "";
    const payment_notes =
      typeof item.payment_notes === "string" ? item.payment_notes.trim() : "";
    if (payment_method.length > 80)
      throw new ValidationError(
        `Forma de pagamento do item ${index + 1}: informe até 80 caracteres.`,
      );
    if (paid && !payment_method)
      throw new ValidationError(
        `Selecione a forma de pagamento do item ${index + 1}.`,
      );
    if (payment_notes.length > 240)
      throw new ValidationError(
        `Observação de pagamento do item ${index + 1}: informe até 240 caracteres.`,
      );

    return {
      variant_id: objectUuid(item, "variant_id"),
      location_id: objectUuid(item, "location_id"),
      code: objectText(item, "code", "Lote interno", 0, 80).toUpperCase(),
      supplier_lot: objectText(
        item,
        "supplier_lot",
        "Lote do fornecedor",
        0,
        80,
      ),
      manufactured_on,
      expires_on,
      expiry_source,
      unit,
      quantity,
      net_weight_kg: objectDecimal(item, "net_weight_kg", 6, false, true),
      total_cost: objectMoney(item, "total_cost", true)!,
      inspection_photo_ids: item.inspection_photo_ids,
      inspection_notes: objectText(
        item,
        "inspection_notes",
        "Inspeção de qualidade",
        3,
        1000,
      ),
      paid,
      paid_on,
      due_on,
      payment_method,
      payment_notes,
    };
  });

  const invoicePhoto = data.get("invoice_photo_id");
  const invoice_photo_id =
    typeof invoicePhoto === "string" && invoicePhoto.trim()
      ? invoicePhoto.trim()
      : "";
  if (invoice_photo_id && !isUuid(invoice_photo_id))
    throw new ValidationError("Foto da nota fiscal inválida.");
  if (
    invoice_photo_id &&
    items.some(
      (item) =>
        Array.isArray(item.inspection_photo_ids) &&
        item.inspection_photo_ids.includes(invoice_photo_id),
    )
  )
    throw new ValidationError("Anexe a foto da nota separadamente dos itens.");

  return {
    p_request_id: uuidField(data, "request_id"),
    p_data: {
      supplier_id: uuidField(data, "supplier_id"),
      reference: textField(
        data,
        "reference",
        "Nota fiscal ou referência",
        1,
        80,
      ),
      received_at: received,
      items,
      ...(invoice_photo_id ? { invoice_photo_id } : {}),
    },
  };
}
export function dispatchInput(data: FormData) {
  const dispatchedOn = dateField(data, "dispatched_on");
  if (!dispatchedOn || dispatchedOn > businessDate())
    throw new ValidationError("A data do despacho não pode estar no futuro.");
  const customer_id = uuidField(data, "customer_id");
  const destinationRaw = data.get("destination");
  const destination =
    typeof destinationRaw === "string" ? destinationRaw.trim() : "";
  if (destination && (destination.length < 2 || destination.length > 120))
    throw new ValidationError("Selecione o cliente do despacho.");
  const notesRaw = data.get("notes");
  const notes = typeof notesRaw === "string" ? notesRaw.trim() : "";
  if (notes.length > 240)
    throw new ValidationError("Observação: informe até 240 caracteres.");
  const paid = data.get("paid") !== "false";
  const paidOn = paid
    ? typeof data.get("paid_on") === "string" &&
      String(data.get("paid_on")).trim()
      ? dateField(data, "paid_on")
      : dispatchedOn
    : null;
  if (paid && paidOn && paidOn > businessDate())
    throw new ValidationError(
      "A data do recebimento não pode estar no futuro.",
    );
  const dueOn = paid ? paidOn : dateField(data, "due_on");
  const paymentMethodRaw = data.get("payment_method");
  const paymentNotesRaw = data.get("payment_notes");
  const payment_method =
    typeof paymentMethodRaw === "string" ? paymentMethodRaw.trim() : "";
  const payment_notes =
    typeof paymentNotesRaw === "string" ? paymentNotesRaw.trim() : "";
  if (payment_method.length > 80)
    throw new ValidationError("Forma de pagamento: informe até 80 caracteres.");
  if (paid && !payment_method)
    throw new ValidationError("Selecione a forma de pagamento.");
  if (payment_notes.length > 240)
    throw new ValidationError(
      "Observação de pagamento: informe até 240 caracteres.",
    );

  let rawItems: unknown;
  try {
    rawItems = JSON.parse(textField(data, "items", "Itens", 2, 100000));
  } catch {
    throw new ValidationError("Confira os itens deste despacho.");
  }
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50)
    throw new ValidationError("Informe de 1 a 50 itens por despacho.");

  const seen = new Set<string>();
  const items = rawItems.map((rawItem, index) => {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem))
      throw new ValidationError("Confira os itens deste despacho.");
    const item = rawItem as Record<string, unknown>;
    const variant_id = objectUuid(item, "variant_id");
    if (seen.has(variant_id))
      throw new ValidationError(
        `O produto do item ${index + 1} já está neste despacho.`,
      );
    seen.add(variant_id);
    const unit = objectText(item, "unit", "Unidade", 1, 3);
    if (!Object.hasOwn(units, unit))
      throw new ValidationError("Selecione uma unidade válida.");
    const quantity = objectDecimal(item, "quantity")!;
    if (["un", "pct", "cx"].includes(unit) && !Number.isInteger(quantity))
      throw new ValidationError(
        "Unidades, pacotes e caixas exigem quantidade inteira.",
      );
    const unit_price = objectMoney(item, "unit_price")!;
    return { variant_id, quantity, unit, unit_price };
  });

  return {
    p_request_id: uuidField(data, "request_id"),
    p_customer_id: customer_id,
    p_data: {
      customer_id,
      destination,
      dispatched_on: dispatchedOn,
      notes,
      paid,
      paid_on: paidOn,
      due_on: dueOn,
      payment_method,
      payment_notes,
      items,
    },
  };
}
export function safeReturnPath(value: unknown) {
  return typeof value === "string" &&
    (value === "/suporte/relatar" ||
      /^\/(?:dashboard|terminal|gestao|portal)(?:\/[a-zA-Z0-9/-]*)?$/.test(
        value,
      ))
    ? value
    : "/dashboard";
}
export function listParams(params: SearchParams) {
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const pageValue =
    typeof params.pagina === "string" ? Number(params.pagina) : 1;
  const page =
    Number.isSafeInteger(pageValue) && pageValue > 0
      ? Math.min(pageValue, 100000)
      : 1;
  return {
    q,
    page,
    from: (page - 1) * 25,
    to: page * 25 - 1,
    pattern: `%${q.replace(/[\\%_]/g, "\\$&")}%`,
  };
}

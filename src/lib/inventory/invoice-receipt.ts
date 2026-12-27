import { formatMoneyInput, parseMoney } from "@/lib/formatters";
import {
  matchReceivableItem,
  matchSupplier,
} from "@/lib/inventory/invoice-match";
import {
  isFruitCategory,
  units,
  type InventoryVariant,
  type Location,
  type Supplier,
  type Unit,
} from "@/lib/inventory/types";
import { addDays } from "@/lib/inventory/validation";

export type ExtractedInvoiceSupplier = {
  name: string;
  cnpj: string;
  phone: string;
  address: string;
  contact_name: string;
};

export type ExtractedInvoiceItem = {
  description: string;
  quantity: string;
  unit: string;
  unit_price: string;
  total: string;
  expires_on: string;
};

export type ExtractedInvoice = {
  invoice_number: string;
  issued_on: string;
  supplier: ExtractedInvoiceSupplier;
  items: ExtractedInvoiceItem[];
  total: string;
  payment_notes: string;
  notes: string;
  paid: boolean | null;
};

export type AppliedInvoiceItem = {
  variant_id: string;
  extracted_description: string;
  quantity: string;
  unit: Unit;
  total_cost: string;
  location_id: string;
  expires_on: string;
  paid: boolean;
  paid_on: string;
  payment_notes: string;
};

export type AppliedInvoiceReceipt = {
  supplierId: string;
  unmatchedSupplier: ExtractedInvoiceSupplier | null;
  reference: string;
  receivedAt: string;
  items: AppliedInvoiceItem[];
  notice: string;
};

const unitAliases: Record<string, Unit> = {
  kg: "kg",
  kilo: "kg",
  kilos: "kg",
  quilograma: "kg",
  quilogramas: "kg",
  g: "g",
  gr: "g",
  grama: "g",
  gramas: "g",
  l: "l",
  lt: "l",
  litro: "l",
  litros: "l",
  un: "un",
  und: "un",
  unid: "un",
  unidade: "un",
  unidades: "un",
  pc: "un",
  peca: "un",
  pecas: "un",
  pct: "pct",
  pcte: "pct",
  pacote: "pct",
  pacotes: "pct",
  cx: "cx",
  cxa: "cx",
  caixa: "cx",
  caixas: "cx",
};

export function emptyExtractedInvoice(): ExtractedInvoice {
  return {
    invoice_number: "",
    issued_on: "",
    supplier: {
      name: "",
      cnpj: "",
      phone: "",
      address: "",
      contact_name: "",
    },
    items: [],
    total: "",
    payment_notes: "",
    notes: "",
    paid: null,
  };
}

export function invoiceHasUsefulData(invoice: ExtractedInvoice) {
  return Boolean(
    invoice.invoice_number ||
    invoice.supplier.name ||
    invoice.supplier.cnpj ||
    invoice.items.length ||
    invoice.total,
  );
}

export function normalizeInvoiceUnit(raw: string): Unit {
  const key = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z]/g, "");
  return unitAliases[key] ?? "kg";
}

export function formatInvoiceQuantity(raw: string, unit: Unit) {
  const normalized = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) return "";
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return "";
  const integerUnit = unit === "un" || unit === "pct" || unit === "cx";
  const amount = integerUnit ? Math.round(value) : value;
  if (integerUnit && amount <= 0) return "";
  return String(amount).replace(".", ",");
}

export function formatInvoiceMoney(raw: string) {
  const parsed = parseFlexibleMoney(raw);
  if (parsed === null) return "";
  return formatMoneyInput(parsed);
}

export function parseFlexibleMoney(raw: unknown) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  if (typeof raw !== "string") return null;
  const trimmed = raw.replace(/R\$\s?/gi, "").trim();
  if (!trimmed) return null;
  const direct = parseMoney(trimmed);
  if (direct !== null) return direct;
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0 || value > 999999999) return null;
  return Math.round(value * 100) / 100;
}

export function preferredReceiptLocation(
  variant: InventoryVariant | undefined,
  locations: Location[],
) {
  if (!variant) return "";
  const preferred = locations.find((location) => {
    const locationName = location.name.toLocaleLowerCase("pt-BR");
    if (isFruitCategory(variant.category_name))
      return locationName === "estoque de frutas";
    if (variant.category_name === "Polpas prontas")
      return locationName === "freezer 1";
    return locationName === "estoque de insumos";
  });
  return preferred?.id ?? "";
}

export function suggestedReceiptExpiry(receivedAt: string) {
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

function itemTotal(
  item: ExtractedInvoiceItem,
  invoiceTotal: string,
  sole: boolean,
) {
  const total = parseFlexibleMoney(item.total);
  if (total !== null) return formatMoneyInput(total);
  const quantity = Number(item.quantity.trim().replace(",", "."));
  const unitPrice = parseFlexibleMoney(item.unit_price);
  if (Number.isFinite(quantity) && quantity > 0 && unitPrice !== null)
    return formatMoneyInput(quantity * unitPrice);
  if (sole) return formatInvoiceMoney(invoiceTotal);
  return "";
}

function receivedAtFromInvoice(issuedOn: string, now: string, today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn)) return now;
  if (issuedOn > today) return now;
  const time = now.slice(11) || "12:00";
  const candidate = `${issuedOn}T${time}`;
  return candidate > now ? now : candidate;
}

export function applyExtractedInvoiceToReceipt(input: {
  invoice: ExtractedInvoice;
  suppliers: Supplier[];
  variants: InventoryVariant[];
  locations: Location[];
  today: string;
  now: string;
}): AppliedInvoiceReceipt {
  const supplierMatch = matchSupplier(input.invoice.supplier, input.suppliers);
  const unmatchedSupplier =
    !supplierMatch &&
    (input.invoice.supplier.name || input.invoice.supplier.cnpj)
      ? input.invoice.supplier
      : null;
  const paid = input.invoice.paid ?? true;
  const paidOn = paid ? input.today : "";
  const paymentNotes = [input.invoice.payment_notes, input.invoice.notes]
    .map((value) => value.trim())
    .filter(Boolean)
    .join(" · ")
    .slice(0, 240);
  const receivedAt = receivedAtFromInvoice(
    input.invoice.issued_on,
    input.now,
    input.today,
  );
  const sole = input.invoice.items.length === 1;
  const items = input.invoice.items.map((item) => {
    const unit = normalizeInvoiceUnit(item.unit);
    const matched = matchReceivableItem(item.description, input.variants);
    const expiresOn =
      item.expires_on && /^\d{4}-\d{2}-\d{2}$/.test(item.expires_on)
        ? item.expires_on
        : matched?.requires_expiry
          ? suggestedReceiptExpiry(receivedAt)
          : "";
    return {
      variant_id: matched?.id ?? "",
      extracted_description: matched ? "" : item.description,
      quantity: formatInvoiceQuantity(item.quantity, unit),
      unit: unit in units ? unit : "kg",
      total_cost: itemTotal(item, input.invoice.total, sole),
      location_id: preferredReceiptLocation(
        matched ?? undefined,
        input.locations,
      ),
      expires_on: expiresOn,
      paid,
      paid_on: paidOn,
      payment_notes: paid ? "" : paymentNotes,
    };
  });

  const unmatchedItems = items.filter((item) => !item.variant_id).length;
  const noticeParts = [
    "Dados da nota preenchidos. Revise os campos antes de registrar.",
  ];
  if (unmatchedSupplier)
    noticeParts.push(
      "O fornecedor lido ainda não está cadastrado. Cadastre-o nesta tela para continuar.",
    );
  if (unmatchedItems)
    noticeParts.push(
      unmatchedItems === 1
        ? "Um item lido ainda não está cadastrado. Cadastre-o ou vincule um item existente."
        : `${unmatchedItems} itens lidos ainda não estão cadastrados. Cadastre-os ou vincule itens existentes.`,
    );

  return {
    supplierId: supplierMatch?.id ?? "",
    unmatchedSupplier,
    reference: input.invoice.invoice_number,
    receivedAt,
    items,
    notice: noticeParts.join(" "),
  };
}

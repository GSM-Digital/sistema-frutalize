import { dateTime, money, quantity, shortDate } from "./format";
import { displayLotCode, visibleCatalogSku } from "./lot-display";
import type { InventoryLot } from "./types";

export const productionProcessSealerLotLabel =
  "Processo de produção / Lote do datador";

export function lotTraceabilityDetails(
  lot: Pick<
    InventoryLot,
    | "is_default"
    | "sku"
    | "variant_name"
    | "location_name"
    | "origin"
    | "sealer_lot_code"
    | "product_name"
    | "supplier_name"
    | "reference"
    | "supplier_lot"
    | "received_at"
    | "initial_quantity"
    | "unit"
    | "initial_weight_kg"
    | "total_cost"
    | "unit_cost"
    | "created_at"
    | "received_by_name"
  >,
  options: {
    sealerLotCode: string | null;
    manufacturedOn: string | null;
    expiresOn: string | null;
    receivedBy?: string;
  },
): [string, string][] {
  const sealerLotCode = options.sealerLotCode;
  const manufacturedOn = options.manufacturedOn;
  const expiresOn = options.expiresOn;
  const receivedBy =
    options.receivedBy?.trim() ||
    lot.received_by_name?.trim() ||
    "Não informado";
  const unifiedLotCode = displayLotCode(sealerLotCode) ?? lot.product_name;
  const details: [string, string][] = [];

  if (!lot.is_default) {
    details.push([
      "Tamanho/embalagem",
      visibleCatalogSku(lot.sku)
        ? `${lot.variant_name} · ${visibleCatalogSku(lot.sku)}`
        : lot.variant_name,
    ]);
  }

  details.push(["Local físico", lot.location_name]);

  if (lot.origin === "preparation") {
    details.push(
      ["Origem", "Preparo de frutas"],
      [
        "Lote de fruta recebido",
        displayLotCode(lot.sealer_lot_code) ?? lot.product_name,
      ],
      ["Preparo", displayLotCode(lot.sealer_lot_code) ?? lot.product_name],
    );
  } else if (lot.origin === "production") {
    details.push(
      ["Origem", "Produção interna"],
      [productionProcessSealerLotLabel, unifiedLotCode],
    );
  } else {
    details.push(
      ["Fornecedor", lot.supplier_name],
      ["Documento", lot.reference],
      ["Lote do fornecedor", lot.supplier_lot || "Não informado"],
    );
  }

  details.push([
    lot.origin === "production"
      ? "Finalização"
      : lot.origin === "preparation"
        ? "Preparo"
        : "Recebimento",
    dateTime(lot.received_at),
  ]);

  if (lot.origin === "supplier") {
    details.push(["Quem recebeu", receivedBy]);
  }

  details.push(
    [
      "Fabricação",
      manufacturedOn ? shortDate(manufacturedOn) : "Não informada",
    ],
    ["Validade", expiresOn ? shortDate(expiresOn) : "Não se aplica"],
  );

  if (sealerLotCode && lot.origin !== "production") {
    details.push([
      "Lote do datador",
      displayLotCode(sealerLotCode) ?? `L ${sealerLotCode}`,
    ]);
  }

  details.push(
    ["Quantidade recebida", quantity(lot.initial_quantity, lot.unit)],
    [
      "Peso líquido recebido",
      lot.initial_weight_kg === null
        ? "Não informado"
        : quantity(lot.initial_weight_kg, "kg"),
    ],
    [
      lot.origin === "production" || lot.origin === "preparation"
        ? "Custo dos insumos"
        : "Preço total de entrada",
      money(lot.total_cost),
    ],
    [`Custo por ${lot.unit}`, money(lot.unit_cost, 6)],
    ["Registro real", dateTime(lot.created_at)],
  );

  return details;
}

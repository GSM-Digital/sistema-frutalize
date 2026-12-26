const generatedSku = /^(FRU|ITEM)-[A-Z0-9]+$/i;
const technicalCode = /^(ITEM|FRU|PRD|PREP)-/i;

export function isGeneratedCatalogSku(sku: string | null | undefined) {
  return Boolean(sku && generatedSku.test(sku.trim()));
}

export function visibleCatalogSku(sku: string | null | undefined) {
  if (!sku || isGeneratedCatalogSku(sku)) return null;
  return sku;
}

export function isTechnicalLotCode(code: string | null | undefined) {
  return Boolean(code && technicalCode.test(code.trim()));
}

export function formatUnifiedLotCode(code: string | null | undefined) {
  const value = code?.trim();
  if (!value) return null;
  return value.startsWith("L ") ? value : `L ${value}`;
}

export function displayLotCode(
  sealerLotCode: string | null | undefined,
  fallback?: string | null,
) {
  return (
    formatUnifiedLotCode(sealerLotCode) ??
    (fallback && !isTechnicalLotCode(fallback) ? fallback : null)
  );
}

export function lotDisplayName(
  productName: string,
  sealerLotCode?: string | null,
) {
  const lot = formatUnifiedLotCode(sealerLotCode);
  return lot ? `${productName} · ${lot}` : productName;
}

export function productionRunLabel(run: {
  sealer_lot_code?: string | null;
  output_product_name?: string | null;
  input_summary?: string | null;
}) {
  const product =
    run.output_product_name?.trim() ||
    run.input_summary?.split(" — ")[0]?.trim() ||
    "Produção";
  return lotDisplayName(product, run.sealer_lot_code);
}

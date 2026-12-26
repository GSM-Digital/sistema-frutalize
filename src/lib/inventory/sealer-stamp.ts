import { addMonths, resolvedShelfLifeMonths } from "./shelf-life";

export const sealerConfirmSeconds = 10;
export const sealerTimeZone = "America/Sao_Paulo";

export type SealerStamp = {
  manufacturedOn: string;
  expiresOn: string;
  lotCode: string;
  productName: string;
  fruitLotCode?: string;
  sequenceOverflow: boolean;
};

export function formatSealerDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-");
  return `${day} ${month} ${year.slice(-2)}`;
}

export function formatSealerLotCode(sequence: number) {
  if (!Number.isInteger(sequence) || sequence < 1)
    throw new Error("Sequencial inválido para o lote do datador.");
  return String(sequence).padStart(4, "0");
}

export function sealerStampLines(stamp: {
  manufacturedOn: string;
  expiresOn: string;
  lotCode: string;
}) {
  return [
    `FAB ${formatSealerDate(stamp.manufacturedOn)}`,
    `VAL ${formatSealerDate(stamp.expiresOn)}`,
    `L ${stamp.lotCode}`,
  ] as const;
}

export function sealerStampText(stamp: {
  manufacturedOn: string;
  expiresOn: string;
  lotCode: string;
}) {
  return sealerStampLines(stamp).join("\n");
}

export function suggestedSealerExpiry(
  manufacturedOn: string,
  months: number | null | undefined,
) {
  return addMonths(manufacturedOn, resolvedShelfLifeMonths(months));
}

export function sealerConfirmRemaining(startedAt: number, now: number) {
  const elapsed = Math.max(0, now - startedAt);
  return Math.max(0, sealerConfirmSeconds - Math.floor(elapsed / 1000));
}

export function sealerConfirmLabel(remaining: number) {
  return remaining > 0 ? `Seguir (${remaining}s)` : "Seguir";
}

export function sealerDialogCanClose(remaining: number) {
  return remaining <= 0;
}

export function parseSealerStamp(value: unknown): SealerStamp | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const manufacturedOn = String(record.manufactured_on ?? "");
  const expiresOn = String(record.expires_on ?? "");
  const lotCode = String(record.sealer_lot_code ?? record.lot_code ?? "");
  const productName = String(record.product_name ?? "");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(manufacturedOn) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ||
    !/^\d{4,}$/.test(lotCode)
  )
    return null;
  return {
    manufacturedOn,
    expiresOn,
    lotCode,
    productName,
    fruitLotCode:
      typeof record.fruit_lot_code === "string" &&
      /^\d{4,}$/.test(record.fruit_lot_code)
        ? record.fruit_lot_code
        : undefined,
    sequenceOverflow: record.sequence_overflow === true || lotCode.length > 4,
  };
}

export function stampFromCard(card: {
  product_name: string;
  code: string;
  sealer_lot_code?: string | null;
  manufactured_on?: string | null;
  expires_on?: string | null;
}): SealerStamp | null {
  return parseSealerStamp({
    manufactured_on: card.manufactured_on,
    expires_on: card.expires_on,
    sealer_lot_code: card.sealer_lot_code,
    product_name: card.product_name,
    fruit_lot_code: card.sealer_lot_code,
  });
}

export function showSealerStampOnBoardCard(stage: number) {
  return stage === 4;
}

export type SealerTrace = {
  manufacturedOn: string;
  expiresOn: string;
  lotCode: string;
};

export function sealerTraceFromValues(values: {
  manufactured_on?: string | null;
  expires_on?: string | null;
  sealer_lot_code?: string | null;
  code?: string | null;
}): SealerTrace | null {
  const stamp = parseSealerStamp({
    manufactured_on: values.manufactured_on,
    expires_on: values.expires_on,
    sealer_lot_code: values.sealer_lot_code,
    product_name: values.code ?? "",
  });
  if (!stamp) return null;
  return {
    manufacturedOn: stamp.manufacturedOn,
    expiresOn: stamp.expiresOn,
    lotCode: stamp.lotCode,
  };
}

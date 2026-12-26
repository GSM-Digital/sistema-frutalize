import type { Unit } from "./types";

export const stockStages = {
  1: "Estoque de frutas",
  2: "Preparação",
  3: "Aguardando produção",
  4: "Produção",
  5: "Estoque congelado",
} as const;

export type StockStage = keyof typeof stockStages;

export type ProductionCard = {
  column_id: string;
  id: string;
  history_lot_id: string;
  detail_lot_id: string;
  production_id: string | null;
  code: string;
  product_name: string;
  location_name: string | null;
  quantity: number;
  unit: Unit;
  expires_on: string | null;
  entered_at: string;
  stage: StockStage;
  can_move: boolean;
  can_return: boolean;
  input_weight_kg: number | null;
  prepared_weight_kg: number | null;
  waste_weight_kg: number | null;
  sealer_lot_code: string | null;
  manufactured_on: string | null;
};

export const productionBoardStages = [1, 2, 3, 4, 5] as const;

export type ProductionColumn = {
  id: string;
  title: string;
  stage: StockStage;
  is_default: boolean;
};

export function fixedProductionColumns(columns: ProductionColumn[]) {
  return productionBoardStages.flatMap((stage) => {
    const column =
      columns.find((entry) => entry.stage === stage && entry.is_default) ??
      columns.find((entry) => entry.stage === stage);
    return column
      ? [{ ...column, title: stockStages[stage], stage, is_default: true }]
      : [];
  });
}

export function fixedProductionBoard(data: StockBoardData): StockBoardData {
  const columns = fixedProductionColumns(data.columns);
  const columnIdsByStage = new Map<StockStage, Set<string>>();
  for (const column of data.columns) {
    const ids = columnIdsByStage.get(column.stage) ?? new Set<string>();
    ids.add(column.id);
    columnIdsByStage.set(column.stage, ids);
  }
  const stats = columns.flatMap((column) => {
    const ids = columnIdsByStage.get(column.stage) ?? new Set([column.id]);
    const entries = data.stats.filter((entry) => ids.has(entry.column_id));
    const samples = entries.reduce((sum, entry) => sum + entry.samples, 0);
    if (!samples) return [];
    const average_seconds = Math.round(
      entries.reduce(
        (sum, entry) => sum + entry.average_seconds * entry.samples,
        0,
      ) / samples,
    );
    return [{ column_id: column.id, samples, average_seconds }];
  });
  return { ...data, columns, stats };
}

export type StockBoardData = {
  server_time: number;
  columns: ProductionColumn[];
  cards: ProductionCard[];
  stats: { column_id: string; average_seconds: number; samples: number }[];
};

export type StockBoardEvent = {
  id: string;
  from_stage: StockStage | null;
  to_stage: StockStage | null;
  entered_at: string;
  seconds: number | null;
  actor_name: string;
  output_lot_id: string | null;
  quantity: number | null;
  unit: Unit | null;
  from_column_title: string | null;
  to_column_title: string | null;
  prepared_weight_kg: number | null;
  input_weight_kg: number | null;
  waste_weight_kg: number | null;
  photo_ids: string[];
};

export function stockStageDuration(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  if (minutes < 1) return "menos de 1 min";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remaining = minutes % 60;
  if (days) return hours ? `${days} d ${hours} h` : `${days} d`;
  if (hours) return remaining ? `${hours} h ${remaining} min` : `${hours} h`;
  return `${minutes} min`;
}

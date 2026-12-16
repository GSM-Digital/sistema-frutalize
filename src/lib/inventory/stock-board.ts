import type { Unit } from "./types";

export const stockStages = {
  1: "Estoque de frutas",
  2: "Preparação",
  3: "Aguardando produção",
  4: "Produção",
  5: "Estoque congelado",
} as const;

export const stockStageOrder = [1, 2, 3, 4, 5] as const;
export type StockStage = (typeof stockStageOrder)[number];

export type StockBoardCard = {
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
};

export type StockBoardData = {
  server_time: number;
  cards: StockBoardCard[];
  stats: { stage: StockStage; average_seconds: number; samples: number }[];
};

export type StockBoardEvent = {
  id: string;
  from_stage: StockStage | null;
  to_stage: StockStage | null;
  entered_at: string;
  seconds: number | null;
  actor_name: string;
  output_lot_id: string | null;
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

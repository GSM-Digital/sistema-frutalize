export function quantity(value: number, unit?: string) {
  return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 6 }).format(value)}${unit ? ` ${unit}` : ""}`;
}
export function shortDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value));
}
export function dateTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}
export function money(value: number, digits = 2) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(value);
}
import type { Unit } from "./types";

const unitNames: Record<Unit, readonly [string, string]> = {
  kg: ["quilo", "quilos"],
  g: ["grama", "gramas"],
  l: ["litro", "litros"],
  un: ["unidade", "unidades"],
  pct: ["pacote", "pacotes"],
  cx: ["caixa", "caixas"],
};

export function quantityInWords(value: number, unit: string) {
  const names = Object.hasOwn(unitNames, unit) ? unitNames[unit as Unit] : null;
  const amount = new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 3,
  }).format(value);
  return `${amount} ${names ? names[value === 1 ? 0 : 1] : unit}`.trimEnd();
}

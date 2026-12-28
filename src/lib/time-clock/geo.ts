export const defaultTimeClockRadiusMeters = 50;
export const earthRadiusMeters = 6_371_000;

export const timeClockEntryTypes = [
  "entrada",
  "saida_intervalo",
  "volta_intervalo",
  "saida",
] as const;

export type TimeClockEntryType = (typeof timeClockEntryTypes)[number];

export const timeClockEntryLabels: Record<TimeClockEntryType, string> = {
  entrada: "Entrada",
  saida_intervalo: "Saída intervalo",
  volta_intervalo: "Volta intervalo",
  saida: "Saída",
};

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

/** Distância em metros entre dois pontos WGS84 pela fórmula de Haversine. */
export function haversineMeters(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
) {
  const dLat = toRadians(latitudeB - latitudeA);
  const dLon = toRadians(longitudeB - longitudeA);
  const lat1 = toRadians(latitudeA);
  const lat2 = toRadians(latitudeB);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistanceMeters(distanceMeters: number) {
  return `${new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 0,
  }).format(Math.round(distanceMeters))} m`;
}

export type TimeClockRadiusCheck =
  | { ok: true; distanceMeters: number }
  | { ok: false; distanceMeters: number | null; message: string };

export function validateTimeClockRadius(input: {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  siteLatitude: number | null | undefined;
  siteLongitude: number | null | undefined;
  radiusMeters?: number | null;
  locationName?: string | null;
}): TimeClockRadiusCheck {
  const locationName = input.locationName?.trim() || "Frutalize";
  const radius =
    input.radiusMeters && input.radiusMeters > 0
      ? input.radiusMeters
      : defaultTimeClockRadiusMeters;
  if (
    input.siteLatitude == null ||
    input.siteLongitude == null ||
    !Number.isFinite(input.siteLatitude) ||
    !Number.isFinite(input.siteLongitude)
  ) {
    return {
      ok: false,
      distanceMeters: null,
      message: `A localização da ${locationName} ainda não foi calibrada. Peça ao administrador para configurar o ponto.`,
    };
  }
  if (
    input.latitude == null ||
    input.longitude == null ||
    !Number.isFinite(input.latitude) ||
    !Number.isFinite(input.longitude)
  ) {
    return {
      ok: false,
      distanceMeters: null,
      message:
        "Não foi possível obter a localização. Ative o GPS e permita o acesso para bater o ponto.",
    };
  }
  const distanceMeters = haversineMeters(
    input.latitude,
    input.longitude,
    input.siteLatitude,
    input.siteLongitude,
  );
  if (distanceMeters > radius) {
    return {
      ok: false,
      distanceMeters,
      message: `Você está a ${formatDistanceMeters(distanceMeters)} da ${locationName}. O ponto só pode ser registrado em até ${radius} m.`,
    };
  }
  return { ok: true, distanceMeters };
}

export function nextTimeClockEntryType(
  todayTypes: readonly TimeClockEntryType[],
): TimeClockEntryType | null {
  if (todayTypes.includes("saida")) return null;
  if (!todayTypes.includes("entrada")) return "entrada";
  if (!todayTypes.includes("saida_intervalo")) return "saida_intervalo";
  if (!todayTypes.includes("volta_intervalo")) return "volta_intervalo";
  return "saida";
}

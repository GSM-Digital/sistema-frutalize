export type ProductionSample = {
  packs: number;
  minutes: number;
};

export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Remove cards abertos demais (noite/fim de semana) e pontos longe da mediana. */
export function filterProductionOutliers(
  samples: ProductionSample[],
  maxMinutes = 8 * 60,
) {
  const usable = samples.filter(
    (sample) => sample.packs > 0 && sample.minutes > 0,
  );
  const rates = usable.map((sample) => sample.minutes / sample.packs);
  const medianRate = median(rates);
  return usable.filter((sample) => {
    if (sample.minutes > maxMinutes) return false;
    if (medianRate === null) return true;
    const rate = sample.minutes / sample.packs;
    return rate >= medianRate / 3 && rate <= medianRate * 3;
  });
}

export function productionRates(samples: ProductionSample[]) {
  const filtered = filterProductionOutliers(samples);
  const packs = filtered.reduce((sum, sample) => sum + sample.packs, 0);
  const minutes = filtered.reduce((sum, sample) => sum + sample.minutes, 0);
  if (!(packs > 0) || !(minutes > 0))
    return {
      filtered,
      minutesPerPack: null as number | null,
      packsPerHour: null as number | null,
    };
  const minutesPerPack = Number((minutes / packs).toFixed(3));
  return {
    filtered,
    minutesPerPack,
    packsPerHour: Number((60 / minutesPerPack).toFixed(3)),
  };
}

export function estimatePreparationWaste(
  inputWeightKg: number | null,
  preparedWeightKg: number | null,
) {
  if (
    inputWeightKg === null ||
    preparedWeightKg === null ||
    !Number.isFinite(inputWeightKg) ||
    !Number.isFinite(preparedWeightKg)
  )
    return null;
  return {
    inputWeightKg,
    preparedWeightKg,
    wasteWeightKg: Number((inputWeightKg - preparedWeightKg).toFixed(6)),
    yieldPercent:
      inputWeightKg > 0
        ? Number(((preparedWeightKg / inputWeightKg) * 100).toFixed(1))
        : null,
  };
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  photoCaptureLabel,
  prefersCameraCapture,
} from "../src/lib/inventory/photo-capture";
import { estimatePreparationWaste } from "../src/lib/inventory/preparation-weight";

function media(matches: Record<string, boolean>) {
  return {
    matchMedia(query: string) {
      return { matches: Boolean(matches[query]) };
    },
  };
}

test("camera capture is reserved for touch devices without hover", () => {
  assert.equal(
    prefersCameraCapture(
      media({ "(pointer: coarse)": true, "(hover: none)": true }),
      5,
    ),
    true,
  );
  assert.equal(
    prefersCameraCapture(
      media({ "(pointer: coarse)": false, "(hover: none)": false }),
      0,
    ),
    false,
  );
  assert.equal(photoCaptureLabel(true), "Tirar foto");
  assert.equal(photoCaptureLabel(false), "Adicionar foto");
});

test("preparation waste uses the weighed output against the entry weight", () => {
  assert.deepEqual(estimatePreparationWaste(10, 7.5), {
    inputWeightKg: 10,
    preparedWeightKg: 7.5,
    wasteWeightKg: 2.5,
    yieldPercent: 75,
  });
  assert.equal(estimatePreparationWaste(null, 7.5), null);
});

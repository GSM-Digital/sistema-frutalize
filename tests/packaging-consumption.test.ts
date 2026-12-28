import assert from "node:assert/strict";
import test from "node:test";
import {
  isBundlePackagingName,
  packagingDebitQuantity,
  plannedPackagingConsumption,
  suggestedBundleQuantity,
} from "../src/lib/inventory/packaging-consumption";

test("a baixa de embalagens soma unidades produzidas e descartadas", () => {
  assert.equal(packagingDebitQuantity(20, 3), 23);
  assert.equal(packagingDebitQuantity(20, 0), 20);
  assert.equal(suggestedBundleQuantity(25), 2);
  assert.equal(suggestedBundleQuantity(9), 0);
  assert.equal(isBundlePackagingName("Pacote com 10 unidades de 100g"), true);
  assert.equal(isBundlePackagingName("Pacote 100g"), false);
  assert.equal(isBundlePackagingName("Pacotes de 100g"), false);
});

test("a prévia da produção separa saquinhos usados, descarte e o pacote de 10", () => {
  const planned = plannedPackagingConsumption({
    producedUnits: 25,
    discardedPackaging: 2,
    bundleQuantity: 2,
    discardedBundles: 1,
    recipes: [
      { inputName: "Pacotes de 100g", quantityPerUnit: 1 },
      { inputName: "Pacote com 10 unidades de 100g", quantityPerUnit: 1 },
    ],
  });
  assert.deepEqual(
    planned.map((item) => ({
      name: item.inputName,
      used: item.used,
      discarded: item.discarded,
      needed: item.needed,
    })),
    [
      { name: "Pacotes de 100g", used: 25, discarded: 2, needed: 27 },
      {
        name: "Pacote com 10 unidades de 100g",
        used: 2,
        discarded: 1,
        needed: 3,
      },
    ],
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogPathForProduct,
  categoriesForStockKind,
  isPackagingCategory,
  stockCatalogKind,
} from "../src/lib/inventory/catalog";

const pulp = { id: "pulp", name: "Polpas prontas", active: true };
const fruit = { id: "fruit", name: "Frutas recebidas", active: true };
const packaging = {
  id: "59d72dcd-27cf-453f-864b-f4e7a7b953c1",
  name: "Embalagens",
  active: true,
};
const boxes = { id: "boxes", name: "Caixas", active: true };
const cleaning = { id: "clean", name: "Limpeza e sanitização", active: true };

test("separa itens, produtos fabricados e embalagens pelo cadastro atual", () => {
  assert.equal(
    stockCatalogKind({
      productName: "Fruta Goiaba",
      categoryId: fruit.id,
      categoryName: fruit.name,
    }),
    "item",
  );
  assert.equal(
    stockCatalogKind({
      productName: "Polpa Goiaba",
      categoryId: pulp.id,
      categoryName: pulp.name,
    }),
    "product",
  );
  assert.equal(
    stockCatalogKind({
      productName: "Pacotes de 100g",
      categoryId: packaging.id,
      categoryName: packaging.name,
    }),
    "packaging",
  );
  assert.equal(
    stockCatalogKind({
      productName: "Pacotes de 100g",
      categoryId: fruit.id,
      categoryName: fruit.name,
    }),
    "packaging",
  );
  assert.equal(
    catalogPathForProduct({
      productName: "Polpa Maracujá",
      categoryName: "Polpas prontas",
    }),
    "/dashboard/cadastros/produtos",
  );
});

test("reconhece a categoria de produção das embalagens e filtra o formulário", () => {
  assert.equal(isPackagingCategory(packaging), true);
  assert.equal(isPackagingCategory(boxes), true);
  assert.equal(isPackagingCategory(fruit), false);
  assert.deepEqual(
    categoriesForStockKind(
      [pulp, fruit, packaging, boxes, cleaning],
      "item",
    ).map(({ name }) => name),
    ["Frutas recebidas", "Limpeza e sanitização"],
  );
  assert.deepEqual(
    categoriesForStockKind(
      [pulp, fruit, packaging, boxes, cleaning],
      "product",
    ).map(({ name }) => name),
    ["Polpas prontas"],
  );
  assert.deepEqual(
    categoriesForStockKind(
      [pulp, fruit, packaging, boxes, cleaning],
      "packaging",
    ).map(({ name }) => name),
    ["Embalagens", "Caixas"],
  );
});

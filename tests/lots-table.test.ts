import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("os cards de lotes do estoque começam minimizados", () => {
  const table = source("src/components/inventory/lots-table.tsx");
  const stockPage = source("src/app/dashboard/lotes/page.tsx");
  const previewPage = source("src/app/visualizar/estoque/page.tsx");

  assert.match(table, /useState<string\[\]>\(\[\]\)/);
  assert.doesNotMatch(table, /lots\.map\(\(lot\) => lot\.id\)/);
  assert.match(table, /function toggleDetails/);
  assert.match(table, /aria-expanded=\{expandedIds\.includes\(lot\.id\)\}/);
  assert.match(table, />\s*Abrir\s*</);
  assert.match(stockPage, /<LotsTable/);
  assert.match(previewPage, /<LotsTable/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("todos os blocos de filtro usam o componente recolhível fechado por padrão", () => {
  const shared = source("src/components/collapsible-filters.tsx");
  assert.match(shared, /<details className=/);
  assert.doesNotMatch(shared, /<details[^>]*\sopen/);

  for (const path of [
    "src/components/time-clock/clock-panel.tsx",
    "src/components/finance/finance-board.tsx",
    "src/components/inventory/lots-column-filters.tsx",
    "src/app/dashboard/lotes/page.tsx",
    "src/app/dashboard/movimentacoes/page.tsx",
    "src/app/dashboard/suporte/page.tsx",
    "src/app/dashboard/cadastros/contas/page.tsx",
    "src/app/dashboard/cadastros/[tipo]/page.tsx",
  ]) {
    const file = source(path);
    assert.match(file, /<CollapsibleFilters/, path);
    assert.match(file, /<\/CollapsibleFilters>/, path);
  }
});

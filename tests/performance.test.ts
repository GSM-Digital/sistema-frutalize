import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("os filtros de coluna do estoque aplicam no cliente sem nova consulta", () => {
  const table = source("src/components/inventory/lots-table.tsx");
  const filters = source("src/components/inventory/lots-column-filters.tsx");
  assert.match(table, /replaceClientQuery/);
  assert.match(table, /filterLotsView/);
  assert.match(filters, /onChange/);
  assert.match(filters, /useMemo/);
});

test("os filtros do financeiro atualizam o extrato sem recarregar o snapshot", () => {
  const board = source("src/components/finance/finance-board.tsx");
  assert.match(board, /replaceClientQuery/);
  assert.match(board, /onQueryChange/);
  assert.match(board, /onPageChange/);
  assert.match(board, /dynamic\(/);
});

test("a lista de lotes pede só as colunas usadas na tela", () => {
  const page = source("src/app/dashboard/lotes/page.tsx");
  assert.match(page, /product_name, variant_name, sku, is_default/);
  assert.doesNotMatch(page, /\.select\("\*"\)/);
});

test("o login não hidrata o diálogo de suporte", () => {
  const root = source("src/app/layout.tsx");
  const dashboard = source("src/app/dashboard/layout.tsx");
  const terminal = source("src/app/terminal/layout.tsx");
  assert.doesNotMatch(root, /ReportDialogProvider/);
  assert.match(dashboard, /ReportDialogProvider/);
  assert.match(terminal, /ReportDialogProvider/);
});

test("a migration de índices de desempenho é aditiva e idempotente", () => {
  const migration = source(
    "supabase/migrations/20261228170000_performance_indexes.sql",
  );
  assert.match(
    migration,
    /create index if not exists merchandise_dispatch_lines_title_id_idx/,
  );
  assert.match(
    migration,
    /create index if not exists financial_titles_due_on_idx/,
  );
  assert.doesNotMatch(migration, /drop /i);
  assert.doesNotMatch(migration, /alter table/i);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("os filtros do financeiro começam recolhidos atrás do botão Filtros", () => {
  const board = source("src/components/finance/finance-board.tsx");
  const shared = source("src/components/collapsible-filters.tsx");

  assert.match(board, /<CollapsibleFilters/);
  assert.doesNotMatch(board, /<CollapsibleFilters[^>]*\sopen/);
  assert.match(shared, /<details/);
  assert.match(shared, /<summary/);
  assert.match(board, /id="finance-filter-panel"/);
  assert.match(board, />\s*Filtros|label/);
  assert.match(shared, /label = "Filtros"/);
  assert.match(
    board,
    /placeholder="Descrição, fornecedor, cliente, produto ou nota…"/,
  );
});

test("os indicadores do financeiro ficam em duas colunas no mobile", () => {
  const css = source("src/app/globals.css");
  assert.match(
    css,
    /@media \(max-width: 767px\) \{[\s\S]*\.finance-indicators \{[\s\S]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/,
  );
  assert.doesNotMatch(
    css,
    /@media \(max-width: 767px\) \{[\s\S]*\.finance-indicators,\s*\.receipt-payment-choices \{\s*grid-template-columns: minmax\(0, 1fr\);/,
  );
});

test("no mobile o clique no card financeiro rola até o extrato", () => {
  const board = source("src/components/finance/finance-board.tsx");
  assert.match(
    board,
    /scrollIntoView\(\{\s*behavior: "smooth",\s*block: "start"/,
  );
  assert.match(board, /max-width: 767px/);
  assert.match(board, /id="finance-extrato"/);
  assert.match(board, /scroll=\{false\}/);
  assert.match(board, /scrollStatementOnMobile/);
});

test("custo e precificação fica entre os saldos das contas e o assistente", () => {
  const board = source("src/components/finance/finance-board.tsx");
  const accounts = board.indexOf('aria-label="Saldo por conta"');
  const pricing = board.indexOf("<FinancePricing");
  const assistant = board.indexOf("<FinanceAssistant");
  assert.ok(accounts > 0 && pricing > accounts && assistant > pricing);
});

test("os cards de contas e bancos ficam em uma coluna no mobile", () => {
  const board = source("src/components/finance/finance-board.tsx");
  const css = source("src/app/globals.css");
  assert.match(
    board,
    /financeAccountBalanceGridClass\(accountBalances\.length\)/,
  );
  assert.match(
    css,
    /@media \(max-width: 767px\) \{[\s\S]*\.finance-account-balances,[\s\S]*grid-template-columns: minmax\(0, 1fr\);/,
  );
});

test("os cards de contas acompanham a quantidade de contas no desktop", () => {
  const css = source("src/app/globals.css");
  const board = source("src/components/finance/finance-board.tsx");

  assert.match(
    board,
    /className="finance-indicators"\s+aria-label="Indicadores financeiros"/,
  );
  assert.match(
    css,
    /\.finance-indicators \{\s*display: grid;\s*gap: var\(--item-gap\);\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/,
  );
  assert.match(
    css,
    /\.finance-account-balances\.is-cols-1 \{\s*grid-template-columns: minmax\(0, 1fr\);/,
  );
  assert.match(
    css,
    /\.finance-account-balances\.is-cols-2 \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/,
  );
  assert.match(
    css,
    /\.finance-account-balances\.is-cols-3 \{\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/,
  );
  assert.match(
    css,
    /\.finance-account-balances\.is-cols-4 \{\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/,
  );
  assert.doesNotMatch(board, /grid-cols-\$\{/);
});

test("os cards do financeiro não mostram a descrição breve abaixo do valor", () => {
  const board = source("src/components/finance/finance-board.tsx");

  assert.doesNotMatch(board, /Projetado /);
  assert.doesNotMatch(board, /sobra \$\{/);
  assert.doesNotMatch(board, /Recebimentos baixados no período/);
  assert.doesNotMatch(board, /A receber \$\{/);
  assert.doesNotMatch(board, /Compras, insumos e despesas pagas/);
  assert.doesNotMatch(board, /Em aberto ou a prazo/);
  assert.doesNotMatch(board, /vencida\$\{/);
  assert.doesNotMatch(board, /Movimentação registrada nesta conta/);
  assert.doesNotMatch(board, /<small>/);
  assert.match(board, /Saldo em caixa/);
  assert.match(board, /Entradas \/ Vendas/);
  assert.match(board, /Saídas \/ Custos/);
  assert.match(board, /Contas a pagar/);
  assert.match(board, /kindHref\("todos"\)/);
  assert.match(board, /kindHref\("entradas"\)/);
  assert.match(board, /kindHref\("saidas"\)/);
});

test("o card selecionado do financeiro não usa borda ou anel branco", () => {
  const css = source("src/app/globals.css");
  const board = source("src/components/finance/finance-board.tsx");

  assert.match(board, /is-active/);
  assert.doesNotMatch(
    css,
    /\.finance-indicator\.is-active \{\s*box-shadow: 0 0 0 2px currentColor;/,
  );
  assert.match(css, /\.finance-indicator\.is-active \{\s*box-shadow: none;/);
  assert.match(
    css,
    /\.finance-indicator-saldo\.is-active,\s*\.finance-indicator-receitas\.is-active \{\s*background: light-dark\(#e8f3e9, var\(--dark-selected\)\);/,
  );
});

test("o extrato financeiro expande detalhes e abre o lote vinculado", () => {
  const board = source("src/components/finance/finance-board.tsx");
  const css = source("src/app/globals.css");
  const load = source("src/lib/finance/load.ts");

  assert.match(board, /function toggleDetails/);
  assert.match(board, /aria-expanded=\{open\}/);
  assert.match(board, /aria-controls=\{detailsId\}/);
  assert.match(board, /finance-entry-chevron/);
  assert.match(board, />\s*Abrir lote\s*</);
  assert.match(board, /Lotes vinculados/);
  assert.match(board, /Cliente \/ fornecedor/);
  assert.match(board, /Observações/);
  assert.match(board, /lotBasePath/);
  assert.match(css, /\.finance-mobile-card\.is-open \.finance-entry-chevron/);
  assert.match(css, /\.finance-entry-row/);
  assert.match(load, /merchandise_dispatch_allocations/);
  assert.match(load, /sealer_lot_code/);
});

test("o gráfico de entradas e saídas começa oculto e usa o ícone de olho", () => {
  const chart = source("src/components/finance/finance-chart.tsx");
  assert.match(chart, /useState\(false\)/);
  assert.match(chart, /aria-expanded=\{open\}/);
  assert.match(chart, /aria-controls="finance-chart-panel"/);
  assert.match(chart, /Mostrar gráfico de entradas e saídas/);
  assert.match(chart, /Ocultar gráfico de entradas e saídas/);
  assert.match(chart, /name=\{open \? "eyeOff" : "eye"\}/);
  assert.match(chart, /hidden=\{!open\}/);
  assert.match(chart, /Composição por categoria/);
});

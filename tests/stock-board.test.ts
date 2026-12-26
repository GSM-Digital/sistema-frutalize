import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  fixedProductionBoard,
  stockStages,
  type ProductionColumn,
  type StockBoardData,
} from "../src/lib/inventory/stock-board";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function column(
  values: Pick<ProductionColumn, "id" | "stage"> & Partial<ProductionColumn>,
): ProductionColumn {
  return {
    title: values.title ?? stockStages[values.stage],
    is_default: values.is_default ?? true,
    ...values,
  };
}

test("a Esteira de produção mantém as cinco colunas fixas na ordem e nos títulos", () => {
  const board = source("src/components/inventory/stock-board.tsx");
  const styles = source("src/components/inventory/stock-board.module.css");
  const actions = source("src/app/dashboard/esteira/actions.ts");

  assert.match(board, /fixedProductionBoard/);
  assert.doesNotMatch(board, /Adicionar coluna/);
  assert.doesNotMatch(board, /Editar título/);
  assert.doesNotMatch(board, /Mover para a esquerda/);
  assert.doesNotMatch(board, /Mover para a direita/);
  assert.doesNotMatch(board, /Mover para/);
  assert.doesNotMatch(board, /moveSelect/);
  assert.doesNotMatch(styles, /moveSelect/);
  assert.match(board, /Enviar para preparação/);
  assert.match(board, /Concluir preparo/);
  assert.match(board, /Iniciar produção/);
  assert.match(board, /Registrar polpa pronta/);
  assert.match(board, /Histórico/);
  assert.doesNotMatch(board, /Ver datador/);
  assert.match(board, /SealerStampDialog/);
  assert.match(board, /SealerStampBlock/);
  assert.match(board, /requireRead: true/);
  assert.match(board, /requireRead: false/);
  assert.match(board, /onOpen=/);
  assert.match(board, /data-sealer-stamp/);
  assert.match(board, /showSealerStampOnBoardCard\(card\.stage\)/);
  assert.doesNotMatch(board, /stage >= 4/);
  assert.match(styles, /stampTrigger/);
  assert.match(styles, /cursor: pointer/);
  assert.doesNotMatch(board, /Opções da coluna/);
  assert.doesNotMatch(board, /Excluir coluna/);
  assert.doesNotMatch(board, /saveProductionColumn/);
  assert.doesNotMatch(board, /columnEditor/);
  assert.doesNotMatch(styles, /columnOptions|columnMenu/);
  assert.doesNotMatch(actions, /saveProductionColumn/);
});

test("no mobile a faixa da Esteira sai da margem da página sem alterar o restante do layout", () => {
  const styles = source("src/components/inventory/stock-board.module.css");
  const layout = source("src/app/globals.css");

  assert.match(
    layout,
    /\.app-content \{[\s\S]*padding-inline: var\(--page-gutter\);/,
  );
  assert.match(
    styles,
    /@media \(max-width: 1023px\) \{\s*\.board \{[\s\S]*width: calc\(100% \+ \(2 \* var\(--page-gutter\)\)\);[\s\S]*margin-inline: calc\(-1 \* var\(--page-gutter\)\);[\s\S]*padding-inline: var\(--page-gutter\);/,
  );
  assert.match(styles, /\.feedback \{[\s\S]*margin-bottom: 0\.85rem;/);
  assert.doesNotMatch(
    styles,
    /@media \(min-width: 1024px\) \{[\s\S]*margin-inline: calc\(-1 \* var\(--page-gutter\)\)/,
  );
});

test("o histórico da esteira mostra a unidade da movimentação, não a do lote aberto", () => {
  const page = source("src/app/dashboard/lotes/[id]/page.tsx");

  assert.match(page, /quantity\(event\.quantity, event\.unit \?\? lot\.unit\)/);
  assert.doesNotMatch(page, /quantity\(event\.quantity, lot\.unit\)/);
  assert.match(page, /Histórico da esteira/);
  assert.doesNotMatch(page, /<dt>Fabricação<\/dt>/);
  assert.doesNotMatch(page, /<dt>Validade<\/dt>/);
  assert.doesNotMatch(page, /<dt>Lote do datador<\/dt>/);
});

test("o quadro ignora títulos, ordem e colunas extras gravados no banco", () => {
  const snapshot: StockBoardData = {
    server_time: 1,
    columns: [
      column({ id: "prod", stage: 4, title: "Linha 2", is_default: true }),
      column({
        id: "extra",
        stage: 2,
        title: "Conferência",
        is_default: false,
      }),
      column({ id: "fruit", stage: 1, title: "Frutas", is_default: true }),
      column({ id: "wait", stage: 3, title: "Espera", is_default: true }),
      column({ id: "prep", stage: 2, title: "Preparo", is_default: true }),
      column({ id: "frozen", stage: 5, title: "Freezer", is_default: true }),
    ],
    cards: [],
    stats: [
      { column_id: "prep", average_seconds: 60, samples: 1 },
      { column_id: "extra", average_seconds: 180, samples: 1 },
    ],
  };

  const board = fixedProductionBoard(snapshot);
  assert.deepEqual(
    board.columns.map((entry) => [entry.stage, entry.title, entry.id]),
    [
      [1, "Estoque de frutas", "fruit"],
      [2, "Preparação", "prep"],
      [3, "Aguardando produção", "wait"],
      [4, "Produção", "prod"],
      [5, "Estoque congelado", "frozen"],
    ],
  );
  assert.deepEqual(board.stats, [
    { column_id: "prep", samples: 2, average_seconds: 120 },
  ]);
});

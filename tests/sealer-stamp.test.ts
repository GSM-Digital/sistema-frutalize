import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  displayLotCode,
  isGeneratedCatalogSku,
  lotDisplayName,
  productionRunLabel,
  visibleCatalogSku,
} from "../src/lib/inventory/lot-display";
import {
  formatSealerLotCode,
  parseSealerStamp,
  sealerConfirmLabel,
  sealerConfirmRemaining,
  sealerConfirmSeconds,
  sealerDialogCanClose,
  sealerStampLines,
  sealerStampText,
  sealerTraceFromValues,
  showSealerStampOnBoardCard,
  stampFromCard,
  suggestedSealerExpiry,
} from "../src/lib/inventory/sealer-stamp";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("o datador da seladora Cetro formata FAB, VAL e L no lote sequencial", () => {
  assert.deepEqual(
    sealerStampLines({
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
      lotCode: "0001",
    }),
    ["FAB 26 12 26", "VAL 26 12 27", "L 0001"],
  );
  assert.equal(
    sealerStampText({
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
      lotCode: "0001",
    }),
    "FAB 26 12 26\nVAL 26 12 27\nL 0001",
  );
  assert.equal(suggestedSealerExpiry("2026-12-26", 12), "2027-12-26");
  assert.equal(suggestedSealerExpiry("2026-12-26", null), "2027-12-26");
});

test("o lote sequencial usa no mínimo quatro dígitos e não reinicia", () => {
  assert.equal(formatSealerLotCode(1), "0001");
  assert.equal(formatSealerLotCode(2), "0002");
  assert.equal(formatSealerLotCode(10), "0010");
  assert.equal(formatSealerLotCode(9999), "9999");
  assert.equal(formatSealerLotCode(10000), "10000");
});

test("o popup do datador segura o Seguir por 10 segundos e só então libera o fechamento", () => {
  assert.equal(sealerConfirmSeconds, 10);
  assert.equal(sealerConfirmRemaining(1_000, 1_000), 10);
  assert.equal(sealerConfirmRemaining(1_000, 1_999), 10);
  assert.equal(sealerConfirmRemaining(1_000, 2_000), 9);
  assert.equal(sealerConfirmRemaining(1_000, 10_999), 1);
  assert.equal(sealerConfirmRemaining(1_000, 11_000), 0);
  assert.equal(sealerConfirmLabel(10), "Seguir (10s)");
  assert.equal(sealerConfirmLabel(9), "Seguir (9s)");
  assert.equal(sealerConfirmLabel(0), "Seguir");
  assert.equal(sealerDialogCanClose(1), false);
  assert.equal(sealerDialogCanClose(0), true);

  const dialog = source("src/components/inventory/sealer-stamp-dialog.tsx");
  const board = source("src/components/inventory/stock-board.tsx");
  assert.match(dialog, /Configure o datador da seladora/);
  assert.match(
    dialog,
    /Ajuste o datador da seladora exatamente com estes valores/,
  );
  assert.match(dialog, /onCancel/);
  assert.match(dialog, /event\.preventDefault\(\)/);
  assert.match(dialog, /disabled=\{locked\}/);
  assert.match(dialog, /sealerConfirmLabel/);
  assert.match(board, /requireRead: true/);
  assert.match(board, /requireRead: false/);
  assert.match(board, /showSealerStampOnBoardCard\(card\.stage\)/);
  assert.doesNotMatch(board, /stage >= 4/);
  assert.match(board, /onOpen=/);
  assert.doesNotMatch(board, /Ver datador/);
  assert.match(dialog, /stampTrigger/);
  assert.match(dialog, /type="button"/);
  assert.match(dialog, /Abrir \$\{stampLabel\}/);
  assert.match(dialog, /stopPropagation/);
  const styles = source("src/components/inventory/stock-board.module.css");
  assert.match(styles, /\.stampDialog \{[\s\S]*gap: 1\.25rem;/);
  assert.match(styles, /\.stampPreview \{[\s\S]*padding: 1\.55rem 1\.6rem;/);
});

test("a esteira lê o carimbo persistido no card de produção e no lote pronto", () => {
  const stamp = parseSealerStamp({
    manufactured_on: "2026-12-26",
    expires_on: "2027-12-26",
    sealer_lot_code: "0001",
    product_name: "Manga",
    fruit_lot_code: "0001",
  });
  assert.equal(stamp?.lotCode, "0001");
  assert.equal(stamp?.sequenceOverflow, false);
  assert.equal(
    stampFromCard({
      product_name: "Manga",
      code: "PRD-1",
      sealer_lot_code: "0001",
      manufactured_on: "2026-12-26",
      expires_on: "2027-12-26",
    })?.lotCode,
    "0001",
  );
  assert.equal(
    stampFromCard({
      product_name: "Manga",
      code: "FRU-1",
      sealer_lot_code: null,
      manufactured_on: null,
      expires_on: null,
    }),
    null,
  );
  assert.equal(showSealerStampOnBoardCard(4), true);
  assert.equal(showSealerStampOnBoardCard(5), false);
  assert.equal(showSealerStampOnBoardCard(3), false);
  assert.deepEqual(
    sealerTraceFromValues({
      manufactured_on: "2026-12-26",
      expires_on: "2027-12-26",
      sealer_lot_code: "0003",
      code: "PRD-20261226-15",
    }),
    {
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
      lotCode: "0003",
    },
  );
  assert.equal(
    sealerTraceFromValues({
      manufactured_on: "2026-12-26",
      expires_on: "2027-12-26",
      sealer_lot_code: null,
    }),
    null,
  );

  const lotPage = source("src/app/dashboard/lotes/[id]/page.tsx");
  const lotTraceability = source("src/lib/inventory/lot-traceability.ts");
  assert.match(lotPage, /lotTraceabilityDetails/);
  assert.match(lotTraceability, /Processo de produção \/ Lote do datador/);
  assert.match(lotTraceability, /"Fabricação"/);
  assert.match(lotTraceability, /"Validade"/);
  assert.match(lotTraceability, /"Lote do datador"/);
  assert.match(lotPage, /Histórico da esteira/);
  assert.doesNotMatch(lotPage, /<dt>Fabricação<\/dt>/);
  assert.doesNotMatch(lotPage, /<dt>Validade<\/dt>/);
  assert.doesNotMatch(lotPage, /<dt>Lote do datador<\/dt>/);
  assert.match(lotPage, /sealerTraces/);
  assert.match(lotPage, /inventory_production_runs/);
  const overflow = parseSealerStamp({
    manufactured_on: "2026-12-26",
    expires_on: "2027-12-26",
    sealer_lot_code: "10000",
    product_name: "Manga",
  });
  assert.equal(overflow?.sequenceOverflow, true);

  const migration = source(
    "supabase/migrations/20261226223000_unified_sealer_lot_sequence.sql",
  );
  assert.match(migration, /private\.sealer_lot_sequence/);
  assert.match(migration, /assign_production_sealer_stamp/);
  assert.match(migration, /lpad\(p_sequence::text, 4, '0'\)/);
  assert.match(migration, /length\(p_sequence::text\) >= 4/);
  assert.match(migration, /sealer_lot_code/);
});

test("a interface mostra o nome do produto e L 0001 sem códigos ITEM, PRD ou FRU", () => {
  assert.equal(displayLotCode("0001"), "L 0001");
  assert.equal(lotDisplayName("Fruta Goiaba", "0001"), "Fruta Goiaba · L 0001");
  assert.equal(
    productionRunLabel({
      sealer_lot_code: "0002",
      output_product_name: "Polpa Goiaba",
    }),
    "Polpa Goiaba · L 0002",
  );
  assert.equal(isGeneratedCatalogSku("FRU-0108E453"), true);
  assert.equal(isGeneratedCatalogSku("ITEM-B957C0CB66C2"), true);
  assert.equal(visibleCatalogSku("FRU-0108E453"), null);
  assert.equal(visibleCatalogSku("POLPA-100"), "POLPA-100");

  const files = [
    "src/components/inventory/stock-board.tsx",
    "src/components/inventory/lots-table.tsx",
    "src/components/inventory/sealer-stamp-dialog.tsx",
    "src/app/dashboard/lotes/[id]/page.tsx",
    "src/app/dashboard/producao/page.tsx",
    "src/app/dashboard/producao/[id]/page.tsx",
    "src/components/inventory/dispatch-form.tsx",
    "src/app/dashboard/cadastros/[tipo]/page.tsx",
  ];
  for (const file of files) {
    const text = source(file);
    assert.doesNotMatch(text, /Lote interno/);
    assert.doesNotMatch(text, /\{card\.code\}/);
    assert.doesNotMatch(text, /\{lot\.code\}/);
    assert.doesNotMatch(text, /\{run\.code\}/);
    assert.doesNotMatch(text, /Ordem \$\{run\.code\}/);
  }
  assert.match(
    source("src/components/inventory/stock-board.tsx"),
    /displayLotCode\(card\.sealer_lot_code\)/,
  );
  assert.match(
    source("src/components/inventory/lots-table.tsx"),
    /displayLotCode\(lot\.sealer_lot_code\)/,
  );
});

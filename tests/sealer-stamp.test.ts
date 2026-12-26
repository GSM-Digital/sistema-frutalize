import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  businessDayOfYear,
  dayOfYear,
  formatSealerLotCode,
  isLeapYear,
  nextSealerSequence,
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

test("o datador da seladora Cetro formata FAB, VAL e L no padrão mecânico", () => {
  assert.deepEqual(
    sealerStampLines({
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
      lotCode: "3601",
    }),
    ["FAB 26 12 26", "VAL 26 12 27", "L 3601"],
  );
  assert.equal(
    sealerStampText({
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
      lotCode: "3601",
    }),
    "FAB 26 12 26\nVAL 26 12 27\nL 3601",
  );
  assert.equal(suggestedSealerExpiry("2026-12-26", 12), "2027-12-26");
  assert.equal(suggestedSealerExpiry("2026-12-26", null), "2027-12-26");
});

test("o dia do ano em America/Sao_Paulo cobre virada, zeros, bissexto e dezembro", () => {
  assert.equal(dayOfYear("2026-01-15"), 15);
  assert.equal(formatSealerLotCode(15, 1), "0151");
  assert.equal(dayOfYear("2026-12-26"), 360);
  assert.equal(formatSealerLotCode(360, 1), "3601");
  assert.equal(dayOfYear("2026-01-01"), 1);
  assert.equal(formatSealerLotCode(1, 1), "0011");
  assert.equal(dayOfYear("2025-12-31"), 365);
  assert.equal(formatSealerLotCode(365, 1), "3651");
  assert.equal(isLeapYear(2024), true);
  assert.equal(dayOfYear("2024-12-31"), 366);
  assert.equal(formatSealerLotCode(366, 1), "3661");
  assert.equal(dayOfYear("2024-02-29"), 60);
  assert.equal(businessDayOfYear(new Date("2026-01-01T02:00:00.000Z")), 365);
  assert.equal(businessDayOfYear(new Date("2026-01-01T03:00:00.000Z")), 1);
});

test("o sequencial do dia incrementa sem repetir código e segue depois do 9º lote", () => {
  assert.equal(nextSealerSequence([], 360), 1);
  assert.equal(nextSealerSequence(["3601"], 360), 2);
  assert.equal(nextSealerSequence(["3601", "3602", "0151"], 360), 3);
  assert.equal(
    nextSealerSequence(
      ["3601", "3602", "3603", "3604", "3605", "3606", "3607", "3608", "3609"],
      360,
    ),
    10,
  );
  assert.equal(formatSealerLotCode(360, 10), "36010");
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
    sealer_lot_code: "3601",
    product_name: "Manga",
    fruit_lot_code: "PREP-1",
  });
  assert.equal(stamp?.lotCode, "3601");
  assert.equal(stamp?.sequenceOverflow, false);
  assert.equal(
    stampFromCard({
      product_name: "Manga",
      code: "PRD-1",
      sealer_lot_code: "3601",
      manufactured_on: "2026-12-26",
      expires_on: "2027-12-26",
    })?.lotCode,
    "3601",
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
      sealer_lot_code: "3603",
      code: "PRD-20261226-15",
    }),
    {
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
      lotCode: "3603",
      productionCode: "PRD-20261226-15",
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
  assert.match(lotPage, /"Fabricação"/);
  assert.match(lotPage, /"Validade"/);
  assert.match(lotPage, /"Lote do datador"/);
  assert.match(lotPage, /Histórico da esteira/);
  assert.match(lotPage, /sealerTraces/);
  assert.match(lotPage, /inventory_production_runs/);
  const overflow = parseSealerStamp({
    manufactured_on: "2026-12-26",
    expires_on: "2027-12-26",
    sealer_lot_code: "36010",
    product_name: "Manga",
  });
  assert.equal(overflow?.sequenceOverflow, true);

  const migration = source(
    "supabase/migrations/20261226210000_sealer_lot_stamp.sql",
  );
  assert.match(migration, /assign_production_sealer_stamp/);
  assert.match(migration, /America\/Sao_Paulo/);
  assert.match(migration, /sealer-lot:/);
  assert.match(migration, /sealer_lot_code/);
});

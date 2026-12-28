import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  allTourCopy,
  overviewSteps,
  pageGuideForPath,
  pageKeyFromPath,
} from "../src/lib/tour/guides";
import {
  mergeTourState,
  parseTourState,
  withTourUpdate,
} from "../src/lib/tour/state";

test("reconhece as telas principais do sistema", () => {
  assert.equal(pageKeyFromPath("/dashboard"), "home");
  assert.equal(pageKeyFromPath("/dashboard/recebimentos/novo"), "receipt");
  assert.equal(pageKeyFromPath("/dashboard/esteira"), "production");
  assert.equal(pageKeyFromPath("/dashboard/lotes"), "stock");
  assert.equal(pageKeyFromPath("/dashboard/despachos/novo"), "dispatch");
  assert.equal(pageKeyFromPath("/dashboard/cadastros/itens"), "items");
  assert.equal(pageKeyFromPath("/dashboard/cadastros/embalagens"), "packaging");
  assert.equal(pageKeyFromPath("/dashboard/cadastros/itens"), "items");
  assert.equal(
    pageKeyFromPath("/dashboard/cadastros/fornecedores"),
    "suppliers",
  );
  assert.equal(pageKeyFromPath("/dashboard/financeiro"), "finance");
  assert.equal(pageKeyFromPath("/dashboard/gestao/staff"), "users");
  assert.ok(pageGuideForPath("/dashboard/lotes")?.steps.length);
  assert.equal(pageGuideForPath("/login"), null);
});

test("o estado do tutorial aceita só marcas conhecidas e mescla o mais recente", () => {
  const parsed = parseTourState({
    overview: "done",
    pages: { home: "skipped", stock: "later", extra: "nope" },
    updatedAt: "2026-12-28T12:00:00.000Z",
  });
  assert.deepEqual(parsed.pages, { home: "skipped", stock: "later" });
  const merged = mergeTourState(
    {
      overview: "later",
      pages: { home: "later" },
      updatedAt: "2026-12-27T12:00:00.000Z",
    },
    parsed,
  );
  assert.equal(merged.overview, "done");
  assert.equal(merged.pages.home, "skipped");
  assert.equal(merged.pages.stock, "later");
  const next = withTourUpdate(merged, { pages: { finance: "done" } });
  assert.equal(next.pages.finance, "done");
  assert.ok(next.updatedAt);
});

test("os textos do tutorial são curtos, em português e sem o termo vetado", () => {
  const copy = allTourCopy();
  assert.ok(overviewSteps.length >= 5);
  for (const text of copy) {
    assert.ok(text.length <= 180, text);
    assert.doesNotMatch(text, /açúcar/i);
  }
  for (const guide of [
    pageGuideForPath("/dashboard"),
    pageGuideForPath("/dashboard/recebimentos/novo"),
    pageGuideForPath("/dashboard/esteira"),
    pageGuideForPath("/dashboard/lotes"),
  ]) {
    assert.ok(guide);
    assert.ok(guide.steps.length >= 3 && guide.steps.length <= 5);
  }
});

test("o guia não dispara ações de negócio e a migration é aditiva", () => {
  const root = readFileSync(
    new URL("../src/components/tour/tour-root.tsx", import.meta.url),
    "utf8",
  );
  const persist = readFileSync(
    new URL("../src/lib/tour/persist.ts", import.meta.url),
    "utf8",
  );
  const migration = readFileSync(
    new URL(
      "../supabase/migrations/20261228170000_staff_onboarding_state.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(root, /\.click\(/);
  assert.doesNotMatch(root, /receiveDelivery|saveCatalog|dispatchMerchandise/);
  assert.match(persist, /onboarding_state/);
  assert.match(migration, /add column if not exists onboarding_state jsonb/);
  assert.match(migration, /staff_self_update_onboarding/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  allTourCopy,
  overviewSteps,
  overviewStepsForRole,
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
      "../supabase/migrations/20261230121000_staff_onboarding_state.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(root, /\.click\(/);
  assert.doesNotMatch(root, /receiveDelivery|saveCatalog|dispatchMerchandise/);
  assert.match(persist, /save_own_onboarding_state/);
  assert.match(migration, /add column if not exists onboarding_state jsonb/);
  assert.match(migration, /save_own_onboarding_state/);
  assert.doesNotMatch(migration, /create policy staff_self_update_onboarding/);
  assert.match(root, /createPortal\(/);
  assert.match(root, /document\.body/);
});

test("o overlay do tutorial fica acima da barra do botão Tutorial", () => {
  const css = readFileSync(
    new URL("../src/components/tour/tour.css", import.meta.url),
    "utf8",
  );
  const headerZ = Number(
    css.match(/\.tour-header \{[\s\S]*?z-index:\s*(\d+)/)?.[1],
  );
  const mobileHeaderZ = Number(
    css.match(
      /@media \(max-width: 639px\) \{[\s\S]*?\.tour-header \{[\s\S]*?z-index:\s*(\d+)/,
    )?.[1],
  );
  const layerZ = Number(
    css.match(/\.tour-layer \{[\s\S]*?z-index:\s*(\d+)/)?.[1],
  );
  assert.ok(layerZ > headerZ);
  assert.ok(layerZ > mobileHeaderZ);
  assert.ok(layerZ < 100);
  assert.ok(headerZ < 60);
  assert.ok(mobileHeaderZ < 45);
  assert.match(css, /\.tour-header \{[\s\S]*?background:\s*transparent/);
  assert.match(
    css,
    /\.app-shell:has\(\.mobile-nav-panel-open\) \.sidebar \{\s*z-index:\s*55;/,
  );
});

test("o tour inicial fica curto e as páginas secundárias têm mini-guia", () => {
  assert.deepEqual(
    overviewStepsForRole("admin").map((step) => step.title),
    [
      "Início",
      "Liza",
      "Receber mercadoria",
      "Esteira de produção",
      "Estoque",
      "Financeiro",
      "Menu",
    ],
  );
  const menu = overviewStepsForRole("admin").find(
    (step) => step.title === "Menu",
  );
  assert.ok(menu);
  assert.match(menu.text, /escuro/);
  assert.match(menu.text, /reporta um problema/);
  assert.equal(
    overviewStepsForRole("admin").some((step) =>
      ["Despachar mercadoria", "Usuários"].includes(step.title),
    ),
    false,
  );

  assert.deepEqual(
    overviewStepsForRole("collaborator").map((step) => step.title),
    ["Início", "Liza", "Esteira de produção", "Estoque", "Menu"],
  );
  assert.deepEqual(
    overviewStepsForRole("manager").map((step) => step.title),
    [
      "Início",
      "Liza",
      "Receber mercadoria",
      "Esteira de produção",
      "Estoque",
      "Menu",
    ],
  );

  for (const path of [
    "/dashboard/despachos/novo",
    "/dashboard/cadastros/itens",
    "/dashboard/cadastros/produtos",
    "/dashboard/cadastros/embalagens",
    "/dashboard/cadastros/fornecedores",
    "/dashboard/cadastros/clientes",
    "/dashboard/cadastros/contas",
    "/dashboard/gestao/staff",
    "/dashboard/suporte",
    "/dashboard/gestao/time",
    "/dashboard/ponto",
  ])
    assert.ok(pageGuideForPath(path, "admin")?.steps.length, path);

  assert.ok(pageGuideForPath("/dashboard/ponto", "collaborator")?.steps.length);
  assert.equal(
    pageGuideForPath("/dashboard/despachos/novo", "collaborator"),
    null,
  );
  assert.equal(pageGuideForPath("/dashboard/financeiro", "collaborator"), null);
  assert.equal(pageGuideForPath("/dashboard/gestao/staff", "manager"), null);
  assert.equal(pageKeyFromPath("/dashboard/gestao/time"), "time");
  assert.equal(pageKeyFromPath("/dashboard/ponto"), "ponto");
});

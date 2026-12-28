import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canAccessCollaboratorPath,
  followStaffRedirects,
  postLoginPath,
  staffHomePath,
  staffPathRedirect,
} from "../src/lib/access-control";
import {
  dashboardHomeGroups,
  dashboardNavGroups,
  mobileBarItems,
} from "../src/lib/navigation";

const collaboratorAllowed = [
  "/dashboard",
  "/dashboard/assistente",
  "/dashboard/esteira",
  "/dashboard/ponto",
  "/dashboard/lotes",
  "/dashboard/lotes/11111111-1111-4111-8111-111111111111",
  "/dashboard/ponto/foto/11111111-1111-4111-8111-111111111111",
  "/dashboard/conta",
  "/dashboard/gestao/documento/11111111-1111-4111-8111-111111111111",
];

const collaboratorBlocked = [
  "/dashboard/financeiro",
  "/dashboard/cadastros/contas",
  "/dashboard/recebimentos/novo",
  "/dashboard/despachos/novo",
  "/dashboard/cadastros/itens",
  "/dashboard/cadastros/produtos",
  "/dashboard/cadastros/embalagens",
  "/dashboard/cadastros/fornecedores",
  "/dashboard/cadastros/clientes",
  "/dashboard/gestao/staff",
  "/dashboard/suporte",
  "/dashboard/assistente/equipe",
  "/dashboard/movimentacoes",
  "/dashboard/producao",
  "/gestao",
  "/gestao/staff",
];

test("a home do colaborador é o Início e o login não volta ao terminal", () => {
  assert.equal(staffHomePath("collaborator"), "/dashboard");
  assert.equal(staffHomePath("admin"), "/dashboard");
  assert.equal(staffHomePath("manager"), "/terminal");
  assert.equal(postLoginPath("collaborator", "/dashboard"), "/dashboard");
  assert.equal(postLoginPath("collaborator", "/terminal"), "/dashboard");
  assert.equal(
    postLoginPath("collaborator", "/terminal/assistente"),
    "/dashboard/assistente",
  );
  assert.equal(postLoginPath("manager", "/dashboard"), "/terminal");
  assert.equal(postLoginPath("admin", "/dashboard"), "/dashboard");
});

test("o colaborador não entra em loop entre /terminal, /terminal/assistente e /dashboard", () => {
  for (const start of [
    "/terminal",
    "/terminal/assistente",
    "/terminal/preparo",
    "/dashboard",
    "/dashboard/assistente",
  ]) {
    const result = followStaffRedirects("collaborator", start);
    assert.equal(result.loop, false, `${start} não pode ciclar`);
    assert.ok(
      result.path === "/dashboard" || result.path === "/dashboard/assistente",
      `${start} deve estabilizar no Início ou na Liza, veio ${result.path}`,
    );
  }
  assert.equal(staffPathRedirect("collaborator", "/dashboard"), null);
  assert.equal(
    staffPathRedirect("collaborator", "/dashboard/assistente"),
    null,
  );
  assert.equal(
    followStaffRedirects("collaborator", "/terminal").path,
    "/dashboard",
  );
  assert.equal(
    followStaffRedirects("collaborator", "/terminal/assistente").path,
    "/dashboard/assistente",
  );
});

test("admin e gestor mantêm as homes estáveis sem ciclo", () => {
  assert.equal(followStaffRedirects("admin", "/dashboard").loop, false);
  assert.equal(followStaffRedirects("admin", "/dashboard").path, "/dashboard");
  assert.equal(
    followStaffRedirects("admin", "/terminal").path,
    "/dashboard/assistente",
  );
  assert.equal(staffPathRedirect("manager", "/terminal"), null);
  assert.equal(staffPathRedirect("manager", "/dashboard"), null);
  assert.equal(followStaffRedirects("manager", "/terminal").loop, false);
});

test("o colaborador vê só Início, Liza, Esteira, Ponto e Estoque", () => {
  assert.deepEqual(
    dashboardNavGroups("collaborator").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    ["Início", "Liza", "Esteira de produção", "Ponto", "Estoque"],
  );
  assert.deepEqual(
    dashboardHomeGroups("collaborator").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    ["Esteira de produção", "Ponto", "Estoque"],
  );
  assert.deepEqual(
    mobileBarItems("collaborator").map(({ label }) => label),
    ["Início", "Menu", "Liza"],
  );
  assert.ok(
    dashboardNavGroups("admin")
      .flatMap(({ links }) => links)
      .some(({ label }) => label === "Financeiro"),
  );
  assert.deepEqual(dashboardNavGroups("manager"), []);
});

test("rotas bloqueadas do colaborador voltam ao Início e as permitidas abrem", () => {
  for (const path of collaboratorAllowed) {
    assert.equal(canAccessCollaboratorPath(path), true, path);
    assert.equal(staffPathRedirect("collaborator", path), null, path);
  }
  for (const path of collaboratorBlocked) {
    assert.equal(canAccessCollaboratorPath(path), false, path);
    const destination = staffPathRedirect("collaborator", path);
    assert.equal(destination, "/dashboard", path);
    assert.equal(followStaffRedirects("collaborator", path).loop, false, path);
  }
  for (const path of collaboratorBlocked) {
    assert.equal(staffPathRedirect("admin", path), null, path);
  }
});

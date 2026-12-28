import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canAccessCollaboratorPath,
  canAccessManagerPath,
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

const managerAllowed = [
  ...collaboratorAllowed,
  "/dashboard/recebimentos/novo",
  "/dashboard/despachos/novo",
  "/dashboard/cadastros",
  "/dashboard/cadastros/itens",
  "/dashboard/cadastros/produtos",
  "/dashboard/cadastros/embalagens",
  "/dashboard/cadastros/fornecedores",
  "/dashboard/cadastros/clientes",
  "/dashboard/cadastros/apresentacoes",
];

const managerBlocked = [
  "/dashboard/financeiro",
  "/dashboard/cadastros/contas",
  "/dashboard/cadastros/locais",
  "/dashboard/cadastros/categorias",
  "/dashboard/gestao/staff",
  "/dashboard/suporte",
  "/dashboard/assistente/equipe",
  "/dashboard/movimentacoes",
  "/dashboard/producao",
  "/gestao",
  "/gestao/staff",
];

test("a home do colaborador e do gestor é o Início e o login não volta ao terminal", () => {
  assert.equal(staffHomePath("collaborator"), "/dashboard");
  assert.equal(staffHomePath("admin"), "/dashboard");
  assert.equal(staffHomePath("manager"), "/dashboard");
  assert.equal(postLoginPath("collaborator", "/dashboard"), "/dashboard");
  assert.equal(postLoginPath("collaborator", "/terminal"), "/dashboard");
  assert.equal(
    postLoginPath("collaborator", "/terminal/assistente"),
    "/dashboard/assistente",
  );
  assert.equal(postLoginPath("manager", "/dashboard"), "/dashboard");
  assert.equal(postLoginPath("manager", "/terminal"), "/dashboard");
  assert.equal(
    postLoginPath("manager", "/dashboard/recebimentos/novo"),
    "/dashboard/recebimentos/novo",
  );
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
  assert.equal(staffPathRedirect("manager", "/dashboard"), null);
  assert.equal(followStaffRedirects("manager", "/terminal").loop, false);
  assert.equal(followStaffRedirects("manager", "/terminal").path, "/dashboard");
  assert.equal(
    followStaffRedirects("manager", "/terminal/assistente").path,
    "/dashboard/assistente",
  );
});

test("o colaborador vê só Início, Liza, Esteira, Ponto e Estoque", () => {
  assert.deepEqual(
    dashboardNavGroups("collaborator").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    ["Início", "Ponto", "Liza", "Esteira de produção", "Estoque"],
  );
  assert.deepEqual(
    dashboardNavGroups("collaborator").map(({ label }) => label),
    ["Geral", "Operação", "Estoque"],
  );
  assert.deepEqual(
    dashboardHomeGroups("collaborator").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    ["Ponto", "Esteira de produção", "Estoque"],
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
});

test("o gestor vê o conjunto do colaborador mais recebimento, despacho e cadastros operacionais", () => {
  assert.deepEqual(
    dashboardNavGroups("manager").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    [
      "Início",
      "Ponto",
      "Liza",
      "Receber mercadoria",
      "Esteira de produção",
      "Despachar mercadoria",
      "Estoque",
      "Itens cadastrados",
      "Produtos cadastrados",
      "Embalagens cadastradas",
      "Fornecedores cadastrados",
      "Clientes cadastrados",
    ],
  );
  assert.deepEqual(
    dashboardHomeGroups("manager").flatMap(({ links }) =>
      links.map(({ label }) => label),
    ),
    [
      "Ponto",
      "Receber mercadoria",
      "Esteira de produção",
      "Despachar mercadoria",
      "Estoque",
      "Itens cadastrados",
      "Produtos cadastrados",
      "Embalagens cadastradas",
      "Fornecedores cadastrados",
      "Clientes cadastrados",
    ],
  );
  assert.equal(
    dashboardNavGroups("manager")
      .flatMap(({ links }) => links)
      .some(({ label }) =>
        ["Financeiro", "Contas e pagamentos", "Usuários", "Suporte"].includes(
          label,
        ),
      ),
    false,
  );
  assert.deepEqual(
    dashboardNavGroups("manager").map(({ label }) => label),
    ["Geral", "Operação", "Estoque", "Cadastros de estoque"],
  );
  assert.deepEqual(
    mobileBarItems("manager").map(({ label }) => label),
    ["Início", "Menu", "Liza"],
  );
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

test("rotas bloqueadas do gestor voltam ao Início e as permitidas abrem", () => {
  for (const path of managerAllowed) {
    assert.equal(canAccessManagerPath(path), true, path);
    assert.equal(staffPathRedirect("manager", path), null, path);
  }
  for (const path of managerBlocked) {
    assert.equal(canAccessManagerPath(path), false, path);
    const destination = staffPathRedirect("manager", path);
    assert.equal(destination, "/dashboard", path);
    assert.equal(followStaffRedirects("manager", path).loop, false, path);
  }
});

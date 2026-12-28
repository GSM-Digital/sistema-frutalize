import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogs,
  customerSearchFilter,
  isCatalogSlug,
} from "../src/lib/inventory/catalog";
import { catalogInput, listParams } from "../src/lib/inventory/validation";
import {
  dashboardHomeGroups,
  dashboardNavGroups,
  dashboardSidebarGroups,
  stockCustomersNavigationLink,
  stockSuppliersNavigationLink,
} from "../src/lib/navigation";

function data(values: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

test("o catálogo de clientes usa a tabela customers e o título da navegação", () => {
  assert.equal(isCatalogSlug("clientes"), true);
  assert.equal(catalogs.clientes.entity, "customers");
  assert.equal(catalogs.clientes.table, "customers");
  assert.equal(catalogs.clientes.kind, null);
  assert.equal(catalogs.clientes.title, "Clientes cadastrados");
  assert.equal(
    stockCustomersNavigationLink.href,
    "/dashboard/cadastros/clientes",
  );
  assert.equal(stockCustomersNavigationLink.label, catalogs.clientes.title);
  assert.equal(stockCustomersNavigationLink.icon, "customer");
});

test("a busca de clientes cobre nome, telefone, e-mail e CPF/CNPJ mascarado", () => {
  const { pattern } = listParams({ q: "11.222.333/0001-81" });
  const filter = customerSearchFilter("11.222.333/0001-81", pattern);
  assert.match(filter, /name\.ilike\."%11\.222\.333\/0001-81%"/);
  assert.match(filter, /phone\.ilike\."%11\.222\.333\/0001-81%"/);
  assert.match(filter, /email\.ilike\."%11\.222\.333\/0001-81%"/);
  assert.match(filter, /document\.ilike\."%11222333000181%"/);

  const byName = customerSearchFilter(
    "Cantinho",
    listParams({ q: "Cantinho" }).pattern,
  );
  assert.match(byName, /name\.ilike\."%Cantinho%"/);
  assert.equal(byName.includes("document.ilike"), false);
});

test("o cadastro de cliente aceita arquivar e reativar sem apagar o histórico", () => {
  const archived = catalogInput(
    "customers",
    data({
      name: "Cantinho Frio",
      document: "",
      phone: "",
      email: "",
      notes: "Entrega pela manhã",
      active: "false",
    }),
  ) as { active: boolean; notes: string };
  assert.equal(archived.active, false);
  assert.equal(archived.notes, "Entrega pela manhã");

  const restored = catalogInput(
    "customers",
    data({
      name: "Cantinho Frio",
      document: "11.222.333/0001-81",
      phone: "62999991234",
      email: "Contato@CantinhoFrio.com",
      notes: "",
      active: "true",
    }),
  ) as { active: boolean; document: string; phone: string; email: string };
  assert.equal(restored.active, true);
  assert.equal(restored.document, "11222333000181");
  assert.equal(restored.phone, "(62) 99999-1234");
  assert.equal(restored.email, "contato@cantinhofrio.com");
});

test("Clientes cadastrados fica abaixo de Fornecedores no menu e na Início", () => {
  const adminHome = dashboardHomeGroups("admin")
    .flatMap(({ links }) => links)
    .map(({ label }) => label);
  const adminNav = dashboardNavGroups("admin")
    .flatMap(({ links }) => links)
    .map(({ label }) => label);
  assert.ok(adminHome.includes("Clientes cadastrados"));
  assert.ok(adminNav.includes("Clientes cadastrados"));
  const catalogLinks =
    dashboardSidebarGroups.find(({ label }) => label === "Cadastros de estoque")
      ?.links ?? [];
  assert.equal(
    catalogLinks.findIndex(({ label }) => label === "Clientes cadastrados"),
    catalogLinks.findIndex(
      ({ label }) => label === stockSuppliersNavigationLink.label,
    ) + 1,
  );

  for (const role of ["operator", "", null]) {
    assert.deepEqual(dashboardHomeGroups(role), []);
    assert.deepEqual(dashboardNavGroups(role), []);
  }
  assert.equal(
    dashboardNavGroups("manager")
      .flatMap(({ links }) => links)
      .some(({ label }) => label === "Clientes cadastrados"),
    true,
  );
  assert.equal(
    dashboardNavGroups("manager")
      .flatMap(({ links }) => links)
      .some(({ label }) => label === "Contas e pagamentos"),
    false,
  );
  assert.equal(
    dashboardNavGroups("collaborator")
      .flatMap(({ links }) => links)
      .some(({ label }) => label === "Clientes cadastrados"),
    false,
  );
});

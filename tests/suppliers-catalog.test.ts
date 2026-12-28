import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogs,
  isCatalogSlug,
  supplierSearchFilter,
} from "../src/lib/inventory/catalog";
import { catalogInput, listParams } from "../src/lib/inventory/validation";
import {
  dashboardHomeGroups,
  dashboardNavGroups,
  dashboardSidebarGroups,
  stockSuppliersNavigationLink,
} from "../src/lib/navigation";

function data(values: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

test("o catálogo de fornecedores usa a tabela suppliers e o título da navegação", () => {
  assert.equal(isCatalogSlug("fornecedores"), true);
  assert.equal(catalogs.fornecedores.entity, "suppliers");
  assert.equal(catalogs.fornecedores.table, "suppliers");
  assert.equal(catalogs.fornecedores.kind, null);
  assert.equal(catalogs.fornecedores.title, "Fornecedores cadastrados");
  assert.equal(
    stockSuppliersNavigationLink.href,
    "/dashboard/cadastros/fornecedores",
  );
  assert.equal(stockSuppliersNavigationLink.label, catalogs.fornecedores.title);
});

test("a busca de fornecedores cobre nome, contato, telefone e CNPJ mascarado", () => {
  const { pattern } = listParams({ q: "11.222.333/0001-81" });
  const filter = supplierSearchFilter("11.222.333/0001-81", pattern);
  assert.match(filter, /name\.ilike\."%11\.222\.333\/0001-81%"/);
  assert.match(filter, /contact_name\.ilike\."%11\.222\.333\/0001-81%"/);
  assert.match(filter, /phone\.ilike\."%11\.222\.333\/0001-81%"/);
  assert.match(filter, /cnpj\.ilike\."%11222333000181%"/);

  const byName = supplierSearchFilter(
    "Sítio",
    listParams({ q: "Sítio" }).pattern,
  );
  assert.match(byName, /name\.ilike\."%Sítio%"/);
  assert.equal(byName.includes("cnpj.ilike"), false);
});

test("o cadastro de fornecedor aceita arquivar e reativar sem apagar o histórico", () => {
  const archived = catalogInput(
    "suppliers",
    data({
      name: "Sítio das Frutas",
      cnpj: "",
      phone: "",
      address: "",
      contact_name: "Ana",
      active: "false",
    }),
  ) as { active: boolean; contact_name: string };
  assert.equal(archived.active, false);
  assert.equal(archived.contact_name, "Ana");

  const restored = catalogInput(
    "suppliers",
    data({
      name: "Sítio das Frutas",
      cnpj: "",
      phone: "",
      address: "",
      contact_name: "Ana",
      active: "true",
    }),
  ) as { active: boolean };
  assert.equal(restored.active, true);
});

test("somente o administrador vê Fornecedores cadastrados no menu e na Início", () => {
  const adminHome = dashboardHomeGroups("admin")
    .flatMap(({ links }) => links)
    .map(({ label }) => label);
  const adminNav = dashboardNavGroups("admin")
    .flatMap(({ links }) => links)
    .map(({ label }) => label);
  assert.ok(adminHome.includes("Fornecedores cadastrados"));
  assert.ok(adminNav.includes("Fornecedores cadastrados"));
  assert.equal(
    dashboardSidebarGroups
      .find(({ label }) => label === "Cadastros de estoque")
      ?.links.find(({ label }) => label === "Fornecedores cadastrados")?.label,
    "Fornecedores cadastrados",
  );

  for (const role of ["operator", "", null]) {
    assert.deepEqual(dashboardHomeGroups(role), []);
    assert.deepEqual(dashboardNavGroups(role), []);
  }
  assert.equal(
    dashboardNavGroups("manager")
      .flatMap(({ links }) => links)
      .some(({ label }) => label === "Fornecedores cadastrados"),
    true,
  );
  assert.equal(
    dashboardNavGroups("collaborator")
      .flatMap(({ links }) => links)
      .some(({ label }) => label === "Fornecedores cadastrados"),
    false,
  );
});

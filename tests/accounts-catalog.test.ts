import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultAccountForMethod,
  financialAccountKindLabel,
  paymentMethodAccountError,
  paymentMethodKindLabel,
} from "../src/lib/finance/accounts";
import { catalogInput } from "../src/lib/inventory/validation";
import {
  dashboardHomeGroups,
  dashboardNavGroups,
  dashboardSidebarGroups,
  stockAccountsNavigationLink,
  stockCustomersNavigationLink,
} from "../src/lib/navigation";

function data(values: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

test("o cadastro de contas aceita banco, caixa e carteira digital", () => {
  const account = catalogInput(
    "financial_accounts",
    data({
      name: "Nubank",
      kind: "bank",
      institution: "Nubank",
      pix_key: "financeiro@frutalize.com",
      notes: "Conta principal",
      active: "true",
    }),
  ) as {
    kind: string;
    institution: string;
    pix_key: string;
    active: boolean;
  };
  assert.equal(account.kind, "bank");
  assert.equal(account.institution, "Nubank");
  assert.equal(account.pix_key, "financeiro@frutalize.com");
  assert.equal(account.active, true);
  assert.equal(financialAccountKindLabel("wallet"), "Carteira digital");
});

test("o método de pagamento guarda a conta padrão e pode ser arquivado", () => {
  const method = catalogInput(
    "payment_methods",
    data({
      name: "Pix",
      kind: "pix",
      default_account_id: "11111111-1111-4111-8111-111111111111",
      notes: "",
      active: "false",
    }),
  ) as { default_account_id: string | null; active: boolean };
  assert.equal(
    method.default_account_id,
    "11111111-1111-4111-8111-111111111111",
  );
  assert.equal(method.active, false);
  assert.equal(paymentMethodKindLabel("transfer"), "Transferência");
});

test("a conta padrão do método é pré-selecionada quando está ativa", () => {
  const accounts = [
    {
      id: "cash",
      name: "Caixa em espécie",
      kind: "cash",
      institution: "",
      pix_key: "",
      notes: "",
      active: true,
    },
    {
      id: "nubank",
      name: "Nubank",
      kind: "bank",
      institution: "Nubank",
      pix_key: "",
      notes: "",
      active: true,
    },
  ];
  const methods = [
    {
      id: "pix",
      name: "Pix",
      kind: "pix",
      default_account_id: "nubank",
      notes: "",
      active: true,
    },
    {
      id: "cash-method",
      name: "Dinheiro",
      kind: "cash",
      default_account_id: "cash",
      notes: "",
      active: true,
    },
  ];
  assert.equal(defaultAccountForMethod("Pix", methods, accounts), "nubank");
  assert.equal(defaultAccountForMethod("Dinheiro", methods, accounts), "cash");
  assert.equal(
    defaultAccountForMethod(
      "Pix",
      [{ ...methods[0], default_account_id: null }],
      accounts,
    ),
    "",
  );
  assert.match(
    paymentMethodAccountError(
      "Pix",
      [{ ...methods[0], default_account_id: null }],
      accounts,
    ),
    /não tem conta padrão/,
  );
  assert.equal(paymentMethodAccountError("Pix", methods, accounts), "");
});

test("Contas e pagamentos fica abaixo de Clientes no menu e na Início", () => {
  const adminHome = dashboardHomeGroups("admin")
    .flatMap(({ links }) => links)
    .map(({ label }) => label);
  const adminNav = dashboardNavGroups("admin")
    .flatMap(({ links }) => links)
    .map(({ label }) => label);
  assert.ok(adminHome.includes("Contas e pagamentos"));
  assert.ok(adminNav.includes("Contas e pagamentos"));
  assert.equal(stockAccountsNavigationLink.href, "/dashboard/cadastros/contas");
  const catalogLinks =
    dashboardSidebarGroups.find(({ label }) => label === "Cadastros de estoque")
      ?.links ?? [];
  assert.equal(
    catalogLinks.findIndex(({ label }) => label === "Contas e pagamentos"),
    catalogLinks.findIndex(
      ({ label }) => label === stockCustomersNavigationLink.label,
    ) + 1,
  );
});

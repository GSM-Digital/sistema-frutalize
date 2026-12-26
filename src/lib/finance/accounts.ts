export const financialAccountKinds = {
  cash: "Dinheiro / Caixa",
  bank: "Banco",
  wallet: "Carteira digital",
} as const;

export type FinancialAccountKind = keyof typeof financialAccountKinds;

export const paymentMethodKinds = {
  pix: "Pix",
  cash: "Dinheiro",
  debit: "Cartão de débito",
  credit: "Cartão de crédito",
  boleto: "Boleto",
  transfer: "Transferência",
  other: "Outro",
} as const;

export type PaymentMethodKind = keyof typeof paymentMethodKinds;

export type FinancialAccountOption = {
  id: string;
  name: string;
  kind: string;
  institution: string;
  pix_key: string;
  notes: string;
  active: boolean;
};

export type PaymentMethodOption = {
  id: string;
  name: string;
  kind: string;
  default_account_id: string | null;
  notes: string;
  active: boolean;
};

export function isFinancialAccountKind(
  value: string,
): value is FinancialAccountKind {
  return Object.hasOwn(financialAccountKinds, value);
}

export function isPaymentMethodKind(value: string): value is PaymentMethodKind {
  return Object.hasOwn(paymentMethodKinds, value);
}

export function financialAccountKindLabel(kind: string) {
  return isFinancialAccountKind(kind) ? financialAccountKinds[kind] : kind;
}

export function paymentMethodKindLabel(kind: string) {
  return isPaymentMethodKind(kind) ? paymentMethodKinds[kind] : kind;
}

export function defaultAccountForMethod(
  methodName: string,
  methods: PaymentMethodOption[],
  accounts: FinancialAccountOption[],
) {
  const method = methods.find(
    (item) =>
      item.active &&
      item.name.toLocaleLowerCase("pt-BR") ===
        methodName.trim().toLocaleLowerCase("pt-BR"),
  );
  const preferred = method?.default_account_id
    ? accounts.find(
        (account) => account.active && account.id === method.default_account_id,
      )
    : undefined;
  if (preferred) return preferred.id;
  const cash =
    accounts.find(
      (account) =>
        account.active &&
        account.name.toLocaleLowerCase("pt-BR") === "caixa em espécie",
    ) ?? accounts.find((account) => account.active && account.kind === "cash");
  return cash?.id ?? accounts.find((account) => account.active)?.id ?? "";
}

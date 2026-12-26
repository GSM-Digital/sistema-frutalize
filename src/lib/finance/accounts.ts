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

export function findPaymentMethod(
  methodName: string,
  methods: PaymentMethodOption[],
) {
  const needle = methodName.trim().toLocaleLowerCase("pt-BR");
  if (!needle) return undefined;
  return methods.find(
    (item) => item.active && item.name.toLocaleLowerCase("pt-BR") === needle,
  );
}

export function defaultAccountForMethod(
  methodName: string,
  methods: PaymentMethodOption[],
  accounts: FinancialAccountOption[],
) {
  const method = findPaymentMethod(methodName, methods);
  const preferred = method?.default_account_id
    ? accounts.find(
        (account) => account.active && account.id === method.default_account_id,
      )
    : undefined;
  return preferred?.id ?? "";
}

export function paymentMethodAccountName(
  methodName: string,
  methods: PaymentMethodOption[],
  accounts: FinancialAccountOption[],
) {
  const accountId = defaultAccountForMethod(methodName, methods, accounts);
  return accounts.find((account) => account.id === accountId)?.name ?? "";
}

export function paymentMethodAccountError(
  methodName: string,
  methods: PaymentMethodOption[],
  accounts: FinancialAccountOption[],
) {
  const trimmed = methodName.trim();
  if (!trimmed) return "Selecione a forma de pagamento.";
  const method = findPaymentMethod(trimmed, methods);
  if (!method) return "Forma de pagamento indisponível.";
  if (!defaultAccountForMethod(trimmed, methods, accounts))
    return `A forma de pagamento ${method.name} não tem conta padrão. Vincule uma conta em Contas e pagamentos.`;
  return "";
}

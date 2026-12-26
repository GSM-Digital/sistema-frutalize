const accountBalanceGridClasses = {
  1: "finance-indicators finance-account-balances is-cols-1",
  2: "finance-indicators finance-account-balances is-cols-2",
  3: "finance-indicators finance-account-balances is-cols-3",
  4: "finance-indicators finance-account-balances is-cols-4",
} as const;

export function financeAccountBalanceColumnCount(accountCount: number) {
  if (!Number.isFinite(accountCount) || accountCount <= 1) return 1;
  if (accountCount === 2) return 2;
  if (accountCount === 3) return 3;
  return 4;
}

export function financeAccountBalanceGridClass(accountCount: number) {
  return accountBalanceGridClasses[
    financeAccountBalanceColumnCount(accountCount)
  ];
}

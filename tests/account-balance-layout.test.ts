import assert from "node:assert/strict";
import test from "node:test";
import {
  financeAccountBalanceColumnCount,
  financeAccountBalanceGridClass,
} from "../src/lib/finance/account-balance-layout";

test("a grade de saldos usa uma coluna por conta até o limite de quatro", () => {
  assert.equal(financeAccountBalanceColumnCount(0), 1);
  assert.equal(financeAccountBalanceColumnCount(1), 1);
  assert.equal(financeAccountBalanceColumnCount(2), 2);
  assert.equal(financeAccountBalanceColumnCount(3), 3);
  assert.equal(financeAccountBalanceColumnCount(4), 4);
  assert.equal(financeAccountBalanceColumnCount(5), 4);
  assert.equal(financeAccountBalanceColumnCount(8), 4);
});

test("as classes da grade de saldos são estáticas e acompanham a quantidade", () => {
  assert.equal(
    financeAccountBalanceGridClass(1),
    "finance-indicators finance-account-balances is-cols-1",
  );
  assert.equal(
    financeAccountBalanceGridClass(2),
    "finance-indicators finance-account-balances is-cols-2",
  );
  assert.equal(
    financeAccountBalanceGridClass(3),
    "finance-indicators finance-account-balances is-cols-3",
  );
  assert.equal(
    financeAccountBalanceGridClass(4),
    "finance-indicators finance-account-balances is-cols-4",
  );
  assert.equal(
    financeAccountBalanceGridClass(6),
    "finance-indicators finance-account-balances is-cols-4",
  );
});

"use client";

import Link from "next/link";
import {
  defaultAccountForMethod,
  type FinancialAccountOption,
  type PaymentMethodOption,
} from "@/lib/finance/accounts";

export function PaymentAccountFields({
  methods,
  accounts,
  method,
  accountId,
  methodFieldId,
  accountFieldId,
  methodLabel = "Forma de pagamento",
  accountLabel = "Conta / banco",
  onMethodChange,
  onAccountChange,
}: {
  methods: PaymentMethodOption[];
  accounts: FinancialAccountOption[];
  method: string;
  accountId: string;
  methodFieldId: string;
  accountFieldId: string;
  methodLabel?: string;
  accountLabel?: string;
  onMethodChange: (method: string, accountId: string) => void;
  onAccountChange: (accountId: string) => void;
}) {
  const activeMethods = methods.filter((item) => item.active);
  const activeAccounts = accounts.filter((item) => item.active);
  const selectedKnown = activeMethods.some((item) => item.name === method);

  return (
    <>
      <div className="field">
        <label htmlFor={methodFieldId}>{methodLabel}</label>
        {activeMethods.length ? (
          <select
            id={methodFieldId}
            value={selectedKnown ? method : method ? "__custom" : ""}
            onChange={(event) => {
              const next = event.target.value;
              if (next === "__custom") return;
              onMethodChange(
                next,
                next
                  ? defaultAccountForMethod(next, methods, accounts)
                  : accountId,
              );
            }}
          >
            <option value="">Selecione</option>
            {activeMethods.map((item) => (
              <option key={item.id} value={item.name}>
                {item.name}
              </option>
            ))}
            {method && !selectedKnown && (
              <option value="__custom">{method}</option>
            )}
          </select>
        ) : (
          <input
            id={methodFieldId}
            maxLength={80}
            value={method}
            onChange={(event) => onMethodChange(event.target.value, accountId)}
            placeholder="Pix, dinheiro, transferência…"
          />
        )}
        {!activeMethods.length && (
          <p className="muted text-sm">
            Cadastre os métodos em{" "}
            <Link className="text-link" href="/dashboard/cadastros/contas">
              Contas e pagamentos
            </Link>
            .
          </p>
        )}
      </div>
      <div className="field">
        <label htmlFor={accountFieldId}>{accountLabel}</label>
        <select
          id={accountFieldId}
          value={accountId}
          onChange={(event) => onAccountChange(event.target.value)}
        >
          <option value="">
            {activeAccounts.length
              ? "Usar a conta padrão"
              : "Conta padrão do sistema"}
          </option>
          {activeAccounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

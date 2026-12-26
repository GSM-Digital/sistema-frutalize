"use client";

import Link from "next/link";
import {
  defaultAccountForMethod,
  paymentMethodAccountName,
  type FinancialAccountOption,
  type PaymentMethodOption,
} from "@/lib/finance/accounts";

export function PaymentAccountFields({
  methods,
  accounts,
  method,
  methodFieldId,
  methodLabel = "Forma de pagamento",
  onMethodChange,
}: {
  methods: PaymentMethodOption[];
  accounts: FinancialAccountOption[];
  method: string;
  methodFieldId: string;
  methodLabel?: string;
  onMethodChange: (method: string) => void;
}) {
  const activeMethods = methods.filter((item) => item.active);
  const selectedKnown = activeMethods.some((item) => item.name === method);
  const linkedAccount = method
    ? paymentMethodAccountName(method, methods, accounts)
    : "";
  const missingAccount =
    Boolean(method) && !defaultAccountForMethod(method, methods, accounts);

  return (
    <div className="field">
      <label htmlFor={methodFieldId}>{methodLabel}</label>
      {activeMethods.length ? (
        <select
          id={methodFieldId}
          required
          value={selectedKnown ? method : method ? "__custom" : ""}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "__custom") return;
            onMethodChange(next);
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
          required
          maxLength={80}
          value={method}
          onChange={(event) => onMethodChange(event.target.value)}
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
      {linkedAccount && (
        <p className="muted text-sm">O valor entra em {linkedAccount}.</p>
      )}
      {missingAccount && (
        <p className="muted text-sm">
          Vincule uma conta a este método em{" "}
          <Link className="text-link" href="/dashboard/cadastros/contas">
            Contas e pagamentos
          </Link>
          .
        </p>
      )}
    </div>
  );
}

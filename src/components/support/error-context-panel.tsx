"use client";

import { useState } from "react";

export function SupportErrorContext({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="grid gap-2" aria-label="Detalhes técnicos do erro">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Detalhes técnicos do erro</h3>
        <button
          type="button"
          className="btn btn-secondary support-error-copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Detalhes copiados" : "Copiar detalhes"}
        </button>
      </div>
      <pre className="support-error-context">{value}</pre>
    </section>
  );
}

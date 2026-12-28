"use client";

import { ErrorAlert } from "@/components/feedback/error-alert";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="notice">
      <h1 className="text-xl font-semibold">
        Não foi possível carregar esta página
      </h1>
      <ErrorAlert
        className="muted my-4"
        message="A página não carregou. Tente novamente. Se o problema continuar, reporte o problema."
        action="abrir a página do painel"
      />
      <button type="button" className="btn btn-primary" onClick={reset}>
        Tentar novamente
      </button>
    </section>
  );
}

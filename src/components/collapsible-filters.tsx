import type { ReactNode } from "react";

/**
 * Bloco de filtros recolhível, fechado por padrão.
 * Usa o mesmo padrão <details>/<summary> das seções recolhíveis
 * (Local de referência, Custo e precificação, Assistente financeiro).
 * Quando há filtros aplicados, o cabeçalho mostra "Filtros · N".
 */
export function CollapsibleFilters({
  activeCount = 0,
  children,
  className = "",
  label = "Filtros",
  detail,
}: {
  activeCount?: number;
  children: ReactNode;
  className?: string;
  label?: string;
  detail?: ReactNode;
}) {
  return (
    <details className={("collapsible-filters " + className).trim()}>
      <summary className="collapsible-filters-summary">
        <span className="collapsible-filters-title">
          {label}
          {activeCount > 0 && (
            <>
              {" · "}
              <span className="collapsible-filters-count">{activeCount}</span>
              <span className="sr-only">
                {activeCount === 1 ? " filtro aplicado" : " filtros aplicados"}
              </span>
            </>
          )}
        </span>
        {detail && <span className="collapsible-filters-detail">{detail}</span>}
        <span className="collapsible-filters-chevron" aria-hidden="true" />
      </summary>
      <div className="collapsible-filters-body">{children}</div>
    </details>
  );
}

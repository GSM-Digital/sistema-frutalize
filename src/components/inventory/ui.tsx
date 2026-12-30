import Link from "next/link";
import type {
  InventoryLot,
  InventoryMovement,
  SearchParams,
} from "@/lib/inventory/types";
import { movementKinds } from "@/lib/inventory/types";
import { dateTime, quantity } from "@/lib/inventory/format";
import { displayLotCode } from "@/lib/inventory/lot-display";
import { ErrorAlert } from "@/components/feedback/error-alert";

export function PageHeading({
  title,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-heading" data-tour="page-heading">
      <div>
        <h1>{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
export function Panel({
  title,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="panel">
      {(title || action) && (
        <div className="panel-heading">
          {title && <h2>{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function EmptyState({
  title,
  description,
  href,
  label,
}: {
  title: string;
  description: string;
  href?: string;
  label?: string;
}) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{description}</p>
      {href && (
        <Link className="btn btn-secondary mt-5" href={href}>
          {label}
        </Link>
      )}
    </div>
  );
}
export function DataNotice() {
  return (
    <div className="notice">
      <h2 className="font-semibold">Não foi possível consultar o estoque</h2>
      <ErrorAlert
        className="mt-2 text-sm leading-6"
        message="Os dados do estoque estão temporariamente indisponíveis. Atualize a página ou entre em contato com o administrador."
        action="consultar o estoque"
      />
      <Link className="text-link mt-3 inline-block" href="/dashboard">
        Voltar à visão geral
      </Link>
    </div>
  );
}
export function LotBadge({
  lot,
  today,
}: {
  lot: Pick<InventoryLot, "quantity" | "expires_on" | "origin">;
  today: string;
}) {
  if (lot.quantity === 0) return <span className="badge">Sem saldo</span>;
  if (lot.expires_on && lot.expires_on < today)
    return <span className="badge badge-danger">Vencido</span>;
  if (lot.origin === "preparation")
    return <span className="badge badge-green">Preparado para despolpa</span>;
  return null;
}
export function MovementsTable({
  movements,
}: {
  movements: InventoryMovement[];
}) {
  return (
    <>
      <ul
        className="movements-mobile-list"
        aria-label="Histórico de movimentações do estoque"
      >
        {movements.map((m) => (
          <li className="movement-mobile-card" key={m.id}>
            <div className="movement-mobile-top">
              <span
                className={`badge ${m.kind === "receipt" ? "badge-green" : m.kind === "loss" ? "badge-danger" : ""}`}
              >
                {movementKinds[m.kind]}
              </span>
              <strong className="tabular-nums">
                {m.quantity > 0 ? "+" : ""}
                {quantity(m.quantity, m.unit)}
              </strong>
            </div>
            <Link
              className="text-link movement-mobile-product"
              href={`/dashboard/lotes/${m.lot_id}`}
            >
              {m.product_name}
            </Link>
            {!m.is_default && (
              <span className="table-sub">{m.variant_name}</span>
            )}
            {displayLotCode(m.sealer_lot_code) && (
              <span className="movement-mobile-code">
                {displayLotCode(m.sealer_lot_code)}
              </span>
            )}
            <p className="movement-mobile-reason">{m.reason}</p>
            <dl className="movement-mobile-meta">
              <div>
                <dt>Saldo após</dt>
                <dd>{quantity(m.balance_after, m.unit)}</dd>
              </div>
              <div>
                <dt>Responsável</dt>
                <dd>{m.actor_name}</dd>
              </div>
              <div>
                <dt>Registrado em</dt>
                <dd>{dateTime(m.created_at)}</dd>
              </div>
              <div>
                <dt>Operação em</dt>
                <dd>{dateTime(m.operated_at)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      <div className="table-scroll movements-desktop-table">
        <table>
          <caption className="sr-only">
            Histórico de movimentações do estoque
          </caption>
          <thead>
            <tr>
              <th>Movimentação</th>
              <th>Item / lote</th>
              <th>Quantidade</th>
              <th>Responsável</th>
              <th>Registro</th>
            </tr>
          </thead>
          <tbody>
            {movements.map((m) => (
              <tr key={m.id}>
                <td>
                  <span
                    className={`badge ${m.kind === "receipt" ? "badge-green" : m.kind === "loss" ? "badge-danger" : ""}`}
                  >
                    {movementKinds[m.kind]}
                  </span>
                  <span className="table-sub max-w-64">{m.reason}</span>
                </td>
                <td>
                  <Link
                    className="text-link"
                    href={`/dashboard/lotes/${m.lot_id}`}
                  >
                    {m.product_name}
                  </Link>
                  <span className="table-sub">
                    {!m.is_default && `${m.variant_name} · `}
                    {displayLotCode(m.sealer_lot_code) ?? m.product_name}
                  </span>
                </td>
                <td className="whitespace-nowrap tabular-nums">
                  {m.quantity > 0 ? "+" : ""}
                  {quantity(m.quantity, m.unit)}
                  <span className="table-sub">
                    Saldo: {quantity(m.balance_after, m.unit)}
                  </span>
                </td>
                <td>{m.actor_name}</td>
                <td className="whitespace-nowrap text-xs leading-5">
                  {dateTime(m.created_at)}
                  <span className="table-sub">
                    Operação: {dateTime(m.operated_at)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
export function Pagination({
  count,
  page,
  path,
  params,
  onPageChange,
}: {
  count: number;
  page: number;
  path: string;
  params: SearchParams;
  onPageChange?: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / 25));
  function href(next: number) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params))
      if (
        typeof value === "string" &&
        !["pagina", "editar", "novo"].includes(key)
      )
        query.set(key, value);
    query.set("pagina", String(next));
    return `${path}?${query}`;
  }
  function pageControl(next: number, label: string) {
    if (onPageChange)
      return (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onPageChange(next)}
        >
          {label}
        </button>
      );
    return (
      <Link className="btn btn-secondary" href={href(next)}>
        {label}
      </Link>
    );
  }
  return (
    <nav className="pagination" aria-label="Paginação">
      <p>
        {count} registro{count !== 1 ? "s" : ""} · Página {page} de {pages}
      </p>
      <div className="flex gap-2">
        {page > 1 && pageControl(page - 1, "Anterior")}
        {page < pages && pageControl(page + 1, "Próxima")}
        {page > pages && pageControl(1, "Primeira página")}
      </div>
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { removeSelectedLots } from "@/app/dashboard/inventory-actions";
import {
  LotFilterTrigger,
  LotsColumnFilters,
} from "@/components/inventory/lots-column-filters";
import { Pagination } from "@/components/inventory/ui";
import {
  replaceClientQuery,
  searchParamsFromLocation,
} from "@/lib/client-query";
import { quantity, shortDate } from "@/lib/inventory/format";
import {
  filterLotsView,
  lotFilterQuery,
  parseLotColumnFilters,
  type LotColumnFilters,
} from "@/lib/inventory/lot-filters";
import { displayLotCode, visibleCatalogSku } from "@/lib/inventory/lot-display";
import type { InventoryLot, SearchParams } from "@/lib/inventory/types";
import { listParams } from "@/lib/inventory/validation";

function LotBadge({ lot, today }: { lot: InventoryLot; today: string }) {
  if (lot.origin === "preparation" && lot.quantity > 0)
    return <span className="badge badge-green">Preparado para despolpa</span>;
  if (lot.quantity === 0) return <span className="badge">Sem saldo</span>;
  if (lot.expires_on && lot.expires_on < today)
    return <span className="badge badge-danger">Vencido</span>;
  return null;
}

function headerSort(
  filters: LotColumnFilters,
  prefix: "item" | "saldo" | "validade",
) {
  if (!filters.order.startsWith(prefix)) return undefined;
  return filters.order.endsWith("desc") ? "descending" : "ascending";
}

export function LotsTable({
  sourceLots,
  today,
  search,
  canWriteOff = true,
  pageSize,
  path,
}: {
  lots?: InventoryLot[];
  sourceLots: InventoryLot[];
  today: string;
  search: SearchParams;
  filteredCount?: number;
  canWriteOff?: boolean;
  pageSize?: number;
  path?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const listPath = path ?? pathname;
  const [columnFilters, setColumnFilters] = useState(() =>
    parseLotColumnFilters(search),
  );
  const [page, setPage] = useState(() => listParams(search).page);
  const filters = columnFilters;
  const filteredLots = useMemo(
    () => filterLotsView(sourceLots, columnFilters, today),
    [sourceLots, columnFilters, today],
  );
  const pages = pageSize
    ? Math.max(1, Math.ceil(filteredLots.length / pageSize))
    : 1;
  const currentPage = Math.min(page, pages);
  const lots = pageSize
    ? filteredLots.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    : filteredLots;
  const filteredCount = filteredLots.length;
  const [selectionMode, setSelectionMode] = useState(false);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, startTransition] = useTransition();
  const inFlight = useRef(false);
  const selectable = lots.filter((lot) => lot.quantity > 0);
  const selected = lots.filter(
    (lot) => selectedIds.includes(lot.id) && lot.quantity > 0,
  );
  const searchKey = JSON.stringify(search);
  const [appliedSearchKey, setAppliedSearchKey] = useState(searchKey);
  if (searchKey !== appliedSearchKey) {
    setAppliedSearchKey(searchKey);
    setColumnFilters(parseLotColumnFilters(search));
    setPage(listParams(search).page);
  }

  useEffect(() => {
    function syncFromHistory() {
      const nextSearch = searchParamsFromLocation();
      setColumnFilters(parseLotColumnFilters(nextSearch));
      setPage(listParams(nextSearch).page);
    }
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, []);

  function applyColumnFilters(next: LotColumnFilters, nextPage = 1) {
    setColumnFilters(next);
    setPage(nextPage);
    setSelectedIds([]);
    setConfirmRemove(false);
    replaceClientQuery(listPath, lotFilterQuery(search, next, nextPage));
  }
  function toggleSelectionMode() {
    if (busy) return;
    if (selectionMode) {
      setSelectedIds([]);
      setConfirmRemove(false);
      setMessage("");
    }
    setSelectionMode(!selectionMode);
  }

  function toggleDetails(id: string) {
    setExpandedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  function toggle(id: string) {
    if (!selectionMode || busy) return;
    setConfirmRemove(false);
    setMessage("");
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  function selectAll() {
    if (!selectionMode || busy) return;
    setConfirmRemove(false);
    setMessage("");
    setSelectedIds((current) =>
      selectable.every((lot) => current.includes(lot.id))
        ? []
        : selectable.map((lot) => lot.id),
    );
  }

  function remove() {
    if (!selectionMode || busy || inFlight.current || !selected.length) return;
    inFlight.current = true;
    const requests = selected.map((lot) => ({
      lotId: lot.id,
      requestId: crypto.randomUUID(),
      quantity: Number(lot.quantity),
    }));
    setConfirmRemove(false);
    startTransition(async () => {
      try {
        const result = await removeSelectedLots(requests);
        const failed = result.failures.filter((item) => item.id);
        setSelectedIds(failed.map((item) => item.id));
        setMessage(
          result.failures.length
            ? `${result.completedIds.length} lote(s) baixado(s). ${result.failures.map((item) => item.message).join(" ")}`
            : `${result.completedIds.length} lote(s) baixado(s) do estoque. Histórico preservado.`,
        );
        router.refresh();
      } catch {
        setMessage(
          "Não foi possível confirmar o resultado. Atualize a página e confira os saldos antes de tentar novamente.",
        );
      } finally {
        inFlight.current = false;
      }
    });
  }

  return (
    <div data-tour="stock-lots">
      <div className="lots-selection-bar">
        {canWriteOff && (
          <button
            type="button"
            className={`btn lots-selection-toggle ${selectionMode ? "btn-primary" : "btn-secondary"}`}
            aria-pressed={selectionMode}
            onClick={toggleSelectionMode}
            disabled={busy || (!selectionMode && !selectable.length)}
          >
            Selecionar vários
          </button>
        )}
        {selectionMode && (
          <label className="lots-select-all">
            <input
              type="checkbox"
              checked={
                selectable.length > 0 &&
                selectable.every((lot) => selectedIds.includes(lot.id))
              }
              onChange={selectAll}
              disabled={busy || !selectable.length}
            />
            {selectable.length > 0 &&
            selectable.every((lot) => selectedIds.includes(lot.id))
              ? "Desselecionar lotes desta página"
              : "Selecionar lotes desta página"}
          </label>
        )}
        {selectionMode && selected.length > 0 && (
          <span className="lots-selected-count">
            {selected.length} selecionado{selected.length === 1 ? "" : "s"}
          </span>
        )}
      </div>
      {selectionMode && selected.length > 0 && (
        <div className="lots-bulk-actions">
          <button
            type="button"
            className="btn lots-remove-button"
            disabled={busy}
            onClick={() => setConfirmRemove(true)}
          >
            Remover do estoque
          </button>
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => {
              setSelectedIds([]);
              setConfirmRemove(false);
            }}
          >
            Limpar seleção
          </button>
        </div>
      )}
      {selectionMode && confirmRemove && (
        <div
          className="lots-remove-confirm"
          role="group"
          aria-label="Confirmar baixa dos lotes selecionados"
        >
          <p>
            <strong>
              Remover {selected.length} lote{selected.length === 1 ? "" : "s"}{" "}
              do estoque?
            </strong>
          </p>
          <p>
            O saldo completo de cada lote será baixado como perda/descarte. A
            movimentação ficará no histórico.
          </p>
          <ul>
            {selected.map((lot) => (
              <li key={lot.id}>
                {lot.product_name}
                {displayLotCode(lot.sealer_lot_code)
                  ? ` · ${displayLotCode(lot.sealer_lot_code)}`
                  : ""}{" "}
                · {quantity(lot.quantity, lot.unit)}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn lots-remove-button"
              onClick={remove}
              disabled={busy}
            >
              Confirmar baixa
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setConfirmRemove(false)}
              disabled={busy}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className="lots-bulk-message" role="status">
          {message}
        </p>
      )}
      <LotsColumnFilters
        lots={sourceLots}
        today={today}
        search={search}
        filters={columnFilters}
        visibleCount={lots.length}
        filteredCount={filteredCount}
        onChange={applyColumnFilters}
      />
      {!lots.length && (
        <div className="empty-state lot-filter-none lot-filter-none-mobile">
          <h3>Nenhum lote com esses filtros</h3>
          <p>
            Remova um filtro ou limpe a seleção das colunas para ver a lista
            completa.
          </p>
        </div>
      )}
      {lots.length > 0 && (
        <ul
          className="lots-mobile-list"
          aria-label="Lotes por item e local de armazenamento"
        >
          {lots.map((lot) => (
            <li
              className={`lot-mobile-card${expandedIds.includes(lot.id) ? " is-open" : ""}${selectionMode && selectedIds.includes(lot.id) ? " lot-selected" : ""}`}
              key={lot.id}
            >
              <div className="lot-mobile-heading">
                {selectionMode && (
                  <label className="lot-select-label">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(lot.id)}
                      onChange={() => toggle(lot.id)}
                      disabled={busy || lot.quantity <= 0}
                      aria-label={`Selecionar lote ${displayLotCode(lot.sealer_lot_code) ?? lot.product_name}`}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="lot-mobile-toggle"
                  aria-expanded={expandedIds.includes(lot.id)}
                  aria-controls={`lot-details-${lot.id}`}
                  onClick={() => toggleDetails(lot.id)}
                >
                  <span className="lot-mobile-identity">
                    <span className="lot-mobile-title">{lot.product_name}</span>
                    {!lot.is_default && (
                      <span className="table-sub">
                        {lot.variant_name}
                        {visibleCatalogSku(lot.sku)
                          ? ` · ${visibleCatalogSku(lot.sku)}`
                          : ""}
                      </span>
                    )}
                    {displayLotCode(lot.sealer_lot_code) && (
                      <span className="table-sub font-mono">
                        {displayLotCode(lot.sealer_lot_code)}
                      </span>
                    )}
                  </span>
                  <span className="lot-mobile-chevron" aria-hidden="true" />
                </button>
                <Link
                  className="lot-mobile-action"
                  href={`/dashboard/lotes/${lot.id}`}
                  aria-label={`Consultar lote ${displayLotCode(lot.sealer_lot_code) ?? lot.product_name}`}
                >
                  Abrir
                </Link>
              </div>
              <div
                className="lot-mobile-details-panel"
                id={`lot-details-${lot.id}`}
                aria-hidden={!expandedIds.includes(lot.id)}
              >
                <dl className="lot-mobile-details">
                  <div className="lot-mobile-location">
                    <dt>Local</dt>
                    <dd>{lot.location_name}</dd>
                  </div>
                  <div>
                    <dt>Saldo</dt>
                    <dd className="tabular-nums font-semibold">
                      {quantity(lot.quantity, lot.unit)}
                    </dd>
                  </div>
                  <div>
                    <dt>Validade</dt>
                    <dd>
                      {lot.expires_on
                        ? shortDate(lot.expires_on)
                        : "Não se aplica"}
                    </dd>
                    <LotBadge lot={lot} today={today} />
                  </div>
                  {lot.origin === "supplier" && (
                    <div>
                      <dt>Quem recebeu</dt>
                      <dd>{lot.received_by_name?.trim() || "Não informado"}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div
        className={`table-scroll lots-desktop-table${selectionMode ? " is-selecting" : ""}`}
      >
        <table>
          <caption className="sr-only">
            Lotes por tamanho/embalagem e local de armazenamento
          </caption>
          <thead>
            <tr>
              {selectionMode && (
                <th>
                  <span className="sr-only">Selecionar</span>
                </th>
              )}
              <th aria-sort={headerSort(filters, "item") ?? "none"}>
                <LotFilterTrigger
                  column="item"
                  label="Item / lote"
                  active={filters.items.length > 0}
                  sorted={filters.order.startsWith("item")}
                  className="lot-header-trigger"
                />
              </th>
              <th>
                <LotFilterTrigger
                  column="local"
                  label="Local"
                  active={filters.locations.length > 0}
                  className="lot-header-trigger"
                />
              </th>
              <th aria-sort={headerSort(filters, "saldo") ?? "none"}>
                <LotFilterTrigger
                  column="saldo"
                  label="Saldo"
                  active={Boolean(filters.balance)}
                  sorted={filters.order.startsWith("saldo")}
                  className="lot-header-trigger"
                />
              </th>
              <th aria-sort={headerSort(filters, "validade") ?? "none"}>
                <LotFilterTrigger
                  column="validade"
                  label="Validade"
                  active={Boolean(filters.expiry)}
                  sorted={filters.order.startsWith("validade")}
                  className="lot-header-trigger"
                />
              </th>
              <th className="table-actions">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {!lots.length && (
              <tr>
                <td colSpan={selectionMode ? 6 : 5}>
                  <div className="empty-state lot-filter-none">
                    <h3>Nenhum lote com esses filtros</h3>
                    <p>
                      Remova um filtro no cabeçalho ou limpe a seleção para ver
                      a lista completa.
                    </p>
                  </div>
                </td>
              </tr>
            )}
            {lots.map((lot) => (
              <tr
                key={lot.id}
                className={
                  selectionMode && selectedIds.includes(lot.id)
                    ? "lot-selected"
                    : ""
                }
              >
                {selectionMode && (
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(lot.id)}
                      onChange={() => toggle(lot.id)}
                      disabled={busy || lot.quantity <= 0}
                      aria-label={`Selecionar lote ${displayLotCode(lot.sealer_lot_code) ?? lot.product_name}`}
                    />
                  </td>
                )}
                <td>
                  <Link
                    className="text-link"
                    href={`/dashboard/lotes/${lot.id}`}
                  >
                    {lot.product_name}
                  </Link>
                  {!lot.is_default && (
                    <span className="table-sub">
                      {lot.variant_name}
                      {visibleCatalogSku(lot.sku)
                        ? ` · ${visibleCatalogSku(lot.sku)}`
                        : ""}
                    </span>
                  )}
                  {displayLotCode(lot.sealer_lot_code) && (
                    <span className="table-sub font-mono">
                      {displayLotCode(lot.sealer_lot_code)}
                    </span>
                  )}
                </td>
                <td>{lot.location_name}</td>
                <td className="tabular-nums whitespace-nowrap font-semibold">
                  {quantity(lot.quantity, lot.unit)}
                </td>
                <td className="whitespace-nowrap">
                  {lot.expires_on ? shortDate(lot.expires_on) : "Não se aplica"}
                  <span className="table-sub">
                    <LotBadge lot={lot} today={today} />
                  </span>
                </td>
                <td className="table-actions">
                  <Link
                    className="text-link whitespace-nowrap"
                    href={`/dashboard/lotes/${lot.id}`}
                    aria-label={`Consultar lote ${displayLotCode(lot.sealer_lot_code) ?? lot.product_name}`}
                  >
                    Abrir
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pageSize && filteredLots.length > 0 && (
        <Pagination
          count={filteredLots.length}
          page={currentPage}
          path={listPath}
          params={search}
          onPageChange={(next) => applyColumnFilters(columnFilters, next)}
        />
      )}
    </div>
  );
}

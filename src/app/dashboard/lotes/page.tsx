import { FilterForm } from "@/components/filter-form";
import { CollapsibleFilters } from "@/components/collapsible-filters";
import Link from "next/link";
import { getDashboardAccess } from "@/lib/auth";
import { addDays, businessDate, listParams } from "@/lib/inventory/validation";
import type { InventoryLot, SearchParams } from "@/lib/inventory/types";
import {
  filterLotsView,
  parseLotColumnFilters,
} from "@/lib/inventory/lot-filters";
import {
  DataNotice,
  EmptyState,
  PageHeading,
  Pagination,
  Panel,
} from "@/components/inventory/ui";
import { LotsTable } from "@/components/inventory/lots-table";
import { stockArea, productionBoardArea } from "@/lib/navigation";

export const instant = false;

async function loadStockLots(
  access: Extract<
    Awaited<ReturnType<typeof getDashboardAccess>>,
    { status: "ready" }
  >,
  {
    q,
    pattern,
    includeEmpty,
    expiry,
    today,
  }: {
    q: string;
    pattern: string;
    includeEmpty: boolean;
    expiry: "" | "proximos" | "vencidos";
    today: string;
  },
) {
  const lots: InventoryLot[] = [];
  for (let from = 0; ; from += 500) {
    let query = access.supabase
      .from("inventory_lots")
      .select("*")
      .order("expires_on", { ascending: true, nullsFirst: false })
      .order("created_at")
      .order("id")
      .range(from, from + 499);
    if (q) query = query.ilike("search_text", pattern);
    if (!includeEmpty) query = query.gt("quantity", 0);
    if (expiry === "proximos")
      query = query
        .gte("expires_on", today)
        .lte("expires_on", addDays(today, 30));
    if (expiry === "vencidos") query = query.lt("expires_on", today);
    const { data, error } = await query;
    if (error || !data) return { lots: null, error: error ?? true };
    lots.push(...data);
    if (data.length < 500) return { lots, error: null };
  }
}

export default async function LotsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const access = await getDashboardAccess();
  if (access.status !== "ready") return null;
  const isAdmin = access.member.role === "admin";
  const canReceive = isAdmin || access.member.role === "manager";
  const search = await searchParams;
  const { q, page, pattern } = listParams(search);
  const today = businessDate();
  const expiry =
    search.validade === "proximos" || search.validade === "vencidos"
      ? search.validade
      : "";
  const includeEmpty = search.zerados === "1";
  const { lots, error } = await loadStockLots(access, {
    q,
    pattern,
    includeEmpty,
    expiry,
    today,
  });
  if (error || !lots) return <DataNotice />;
  const filters = parseLotColumnFilters(search);
  const filtered = filterLotsView(lots, filters, today);
  const pages = Math.max(1, Math.ceil(filtered.length / 25));
  const currentPage = Math.min(page, pages);
  const pageLots = filtered.slice((currentPage - 1) * 25, currentPage * 25);
  return (
    <>
      <PageHeading title={stockArea.label}>
        <div className="flex flex-wrap gap-2">
          <Link className="btn btn-secondary" href={productionBoardArea.href}>
            {productionBoardArea.label}
          </Link>
          {isAdmin && (
            <Link className="btn btn-secondary" href="/dashboard/movimentacoes">
              Ver movimentações
            </Link>
          )}
          {canReceive && (
            <Link
              className="btn btn-primary"
              href="/dashboard/recebimentos/novo"
            >
              ＋ Novo recebimento
            </Link>
          )}
        </div>
      </PageHeading>
      <Panel title="Posição do estoque">
        <CollapsibleFilters
          activeCount={[q, expiry, includeEmpty].filter(Boolean).length}
        >
          <FilterForm
            action={stockArea.href}
            label="Filtrar lotes"
            values={{
              q,
              validade: expiry,
              zerados: includeEmpty ? "1" : "",
            }}
            page={currentPage}
          >
            <div className="filter-search">
              <label htmlFor="lot-search" className="sr-only">
                Buscar item, lote, fornecedor ou local
              </label>
              <input
                id="lot-search"
                name="q"
                defaultValue={q}
                type="search"
                maxLength={80}
                placeholder="Produto, L 0001, fornecedor ou local…"
              />
            </div>
            <div>
              <label htmlFor="lot-expiry" className="sr-only">
                Validade
              </label>
              <select name="validade" id="lot-expiry" defaultValue={expiry}>
                <option value="">Todas as validades</option>
                <option value="proximos">Vencem em até 30 dias</option>
                <option value="vencidos">Vencidos</option>
              </select>
            </div>
            <label className="check-label">
              <input
                type="checkbox"
                name="zerados"
                value="1"
                defaultChecked={includeEmpty}
              />
              Incluir sem saldo
            </label>
            {(q || expiry || includeEmpty) && (
              <Link
                className="filter-clear text-link text-sm"
                href={stockArea.href}
              >
                Limpar
              </Link>
            )}
          </FilterForm>
        </CollapsibleFilters>
        {lots.length ? (
          <LotsTable
            key={`${q}:${currentPage}:${expiry}:${includeEmpty}:${filtered.length}`}
            lots={pageLots}
            sourceLots={lots}
            today={today}
            search={search}
            filteredCount={filtered.length}
            canWriteOff={isAdmin}
          />
        ) : (
          <EmptyState
            title="Nenhum lote nesta consulta"
            description={
              canReceive
                ? "Ajuste os filtros ou registre um recebimento para começar."
                : "Ajuste os filtros para consultar outros lotes."
            }
            href={canReceive ? "/dashboard/recebimentos/novo" : undefined}
            label={canReceive ? "Novo recebimento" : undefined}
          />
        )}
        {lots.length > 0 && (
          <Pagination
            count={filtered.length}
            page={currentPage}
            path={stockArea.href}
            params={search}
          />
        )}
      </Panel>
    </>
  );
}

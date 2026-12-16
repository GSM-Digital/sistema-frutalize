import { FilterForm } from "@/components/filter-form";
import Link from "next/link";
import { getAccess } from "@/lib/auth";
import { addDays, businessDate, listParams } from "@/lib/inventory/validation";
import type { SearchParams } from "@/lib/inventory/types";
import {
  DataNotice,
  EmptyState,
  PageHeading,
  Pagination,
  Panel,
} from "@/components/inventory/ui";
import { LotsTable } from "@/components/inventory/lots-table";
import { StockBoard } from "@/components/inventory/stock-board";
import { stockBoardOptions } from "@/lib/inventory/queries";
import type { StockBoardData } from "@/lib/inventory/stock-board";
export const instant = false;
export default async function LotsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const search = await searchParams;
  const showBalances =
    search.visualizacao === "saldos" ||
    Boolean(search.q || search.validade || search.zerados || search.pagina);
  if (!showBalances) {
    const [board, catalog] = await Promise.all([
      access.supabase.rpc("stock_board_snapshot"),
      stockBoardOptions(access.supabase).catch(() => null),
    ]);
    if (board.error || !board.data || !catalog) return <DataNotice />;
    return (
      <>
        <PageHeading title="Estoque">
          <Link
            className="btn btn-secondary"
            href="/dashboard/lotes?visualizacao=saldos"
          >
            Ver todos os saldos
          </Link>
          <Link className="btn btn-primary" href="/dashboard/recebimentos/novo">
            ＋ Novo recebimento
          </Link>
        </PageHeading>
        <StockBoard
          data={board.data as unknown as StockBoardData}
          today={businessDate()}
          products={catalog.products}
          freezers={catalog.freezers}
        />
      </>
    );
  }
  const { q, page, from, to, pattern } = listParams(search);
  const today = businessDate();
  const expiry =
    search.validade === "proximos" || search.validade === "vencidos"
      ? search.validade
      : "";
  const includeEmpty = search.zerados === "1";
  let query = access.supabase
    .from("inventory_lots")
    .select("*", { count: "exact" })
    .order("expires_on", { ascending: true, nullsFirst: false })
    .order("created_at")
    .order("id")
    .range(from, to);
  if (q) query = query.ilike("search_text", pattern);
  if (!includeEmpty) query = query.gt("quantity", 0);
  if (expiry === "proximos")
    query = query
      .gte("expires_on", today)
      .lte("expires_on", addDays(today, 30));
  if (expiry === "vencidos") query = query.lt("expires_on", today);
  const { data, error, count } = await query;
  if (error) return <DataNotice />;
  return (
    <>
      <PageHeading
        title="Estoque e lotes"
        description="Saldos por tamanho/embalagem e local. Os lotes com menor validade aparecem primeiro."
      >
        <div className="flex flex-wrap gap-2">
          <Link className="btn btn-secondary" href="/dashboard/lotes">
            Voltar ao quadro
          </Link>
          <Link className="btn btn-secondary" href="/dashboard/movimentacoes">
            Ver movimentações
          </Link>
          <Link className="btn btn-primary" href="/dashboard/recebimentos/novo">
            ＋ Novo recebimento
          </Link>
        </div>
      </PageHeading>
      <Panel
        title="Posição do estoque"
        description="Cada saldo mantém a unidade informada no recebimento."
      >
        <FilterForm
          action="/dashboard/lotes"
          label="Filtrar lotes"
          values={{
            visualizacao: "saldos",
            q,
            validade: expiry,
            zerados: includeEmpty ? "1" : "",
          }}
          page={page}
        >
          <input type="hidden" name="visualizacao" value="saldos" />
          <div className="filter-search">
            <label htmlFor="lot-search" className="sr-only">
              Buscar item, SKU, lote, fornecedor ou local
            </label>
            <input
              id="lot-search"
              name="q"
              defaultValue={q}
              type="search"
              maxLength={80}
              placeholder="Produto, SKU, lote, fornecedor ou local…"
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
              href="/dashboard/lotes?visualizacao=saldos"
            >
              Limpar
            </Link>
          )}
        </FilterForm>
        {data.length ? (
          <LotsTable
            key={`${q}:${page}:${expiry}:${includeEmpty}`}
            lots={data}
            today={today}
          />
        ) : (
          <EmptyState
            title="Nenhum lote nesta consulta"
            description="Ajuste os filtros ou registre um recebimento para começar."
            href="/dashboard/recebimentos/novo"
            label="Novo recebimento"
          />
        )}
        <Pagination
          count={count ?? 0}
          page={page}
          path="/dashboard/lotes"
          params={search}
        />
      </Panel>
    </>
  );
}

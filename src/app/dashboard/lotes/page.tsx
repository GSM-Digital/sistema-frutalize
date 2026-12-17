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
import { fruitStockArea, productionBoardArea } from "@/lib/navigation";
export const instant = false;
export default async function LotsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const search = await searchParams;
  const allItems = search.todos === "1";
  const stockPath = allItems
    ? `${fruitStockArea.href}?todos=1`
    : fruitStockArea.href;
  const { q, page, from, to, pattern } = listParams(search);
  const today = businessDate();
  const expiry =
    search.validade === "proximos" || search.validade === "vencidos"
      ? search.validade
      : "";
  const includeEmpty = search.zerados === "1";
  let query = access.supabase
    .from("available_inventory_lots")
    .select("*", { count: "exact" })
    .order("expires_on", { ascending: true, nullsFirst: false })
    .order("created_at")
    .order("id")
    .range(from, to);
  if (!allItems)
    query = query.or(
      "category_name.ilike.Frutas,category_name.ilike.Frutas recebidas",
    );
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
        title={allItems ? "Estoque de todos os itens" : fruitStockArea.label}
        description={
          allItems
            ? "Saldos por tamanho, embalagem e local."
            : "Lotes de frutas que ainda estão no estoque. Os lotes enviados para preparação ficam na Esteira."
        }
      >
        <div className="flex flex-wrap gap-2">
          <Link className="btn btn-secondary" href={productionBoardArea.href}>
            {productionBoardArea.label}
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
        action={
          <Link
            className="text-link text-sm"
            href={
              allItems ? fruitStockArea.href : `${fruitStockArea.href}?todos=1`
            }
          >
            {allItems ? "Ver apenas frutas" : "Ver todos os itens"}
          </Link>
        }
      >
        <FilterForm
          action={fruitStockArea.href}
          label="Filtrar lotes"
          values={{
            todos: allItems ? "1" : "",
            q,
            validade: expiry,
            zerados: includeEmpty ? "1" : "",
          }}
          page={page}
        >
          {allItems && <input type="hidden" name="todos" value="1" />}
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
            <Link className="filter-clear text-link text-sm" href={stockPath}>
              Limpar
            </Link>
          )}
        </FilterForm>
        {data.length ? (
          <LotsTable
            key={`${allItems}:${q}:${page}:${expiry}:${includeEmpty}`}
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
          path={fruitStockArea.href}
          params={search}
        />
      </Panel>
    </>
  );
}

import Link from "next/link";
import { StockBoard } from "@/components/inventory/stock-board";
import { DataNotice, PageHeading } from "@/components/inventory/ui";
import { getDashboardAccess } from "@/lib/auth";
import { stockBoardOptions } from "@/lib/inventory/queries";
import type { StockBoardData } from "@/lib/inventory/stock-board";
import type { SearchParams } from "@/lib/inventory/types";
import { businessDate, isUuid } from "@/lib/inventory/validation";
import { stockArea, productionBoardArea } from "@/lib/navigation";

export const instant = false;

export default async function ProductionBoardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const access = await getDashboardAccess();
  if (access.status !== "ready") return null;
  const canReceive =
    access.member.role === "admin" || access.member.role === "manager";

  const [board, catalog, search] = await Promise.all([
    access.supabase.rpc("production_board_snapshot"),
    stockBoardOptions(access.supabase).catch(() => null),
    searchParams,
  ]);
  if (board.error || !board.data || !catalog) return <DataNotice />;

  const requestedOrder = isUuid(search.finalizar)
    ? search.finalizar
    : undefined;

  return (
    <>
      <PageHeading title={productionBoardArea.label}>
        <Link className="btn btn-secondary" href={stockArea.href}>
          {stockArea.label}
        </Link>
        {canReceive && (
          <Link className="btn btn-primary" href="/dashboard/recebimentos/novo">
            ＋ Novo recebimento
          </Link>
        )}
      </PageHeading>
      <StockBoard
        key={requestedOrder ?? "board"}
        requestedOrder={requestedOrder}
        data={board.data as unknown as StockBoardData}
        today={businessDate()}
        products={catalog.products}
        productsWithoutPackaging={catalog.productsWithoutPackaging}
        freezers={catalog.freezers}
        productInputs={catalog.productInputs}
      />
    </>
  );
}

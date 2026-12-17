import Link from "next/link";
import { StockBoard } from "@/components/inventory/stock-board";
import { DataNotice, PageHeading } from "@/components/inventory/ui";
import { getAccess } from "@/lib/auth";
import { stockBoardOptions } from "@/lib/inventory/queries";
import type { StockBoardData } from "@/lib/inventory/stock-board";
import { businessDate } from "@/lib/inventory/validation";
import { fruitStockArea, productionBoardArea } from "@/lib/navigation";

export const instant = false;

export default async function ProductionBoardPage() {
  const access = await getAccess();
  if (access.status !== "ready") return null;

  const [board, catalog] = await Promise.all([
    access.supabase.rpc("production_board_snapshot"),
    stockBoardOptions(access.supabase).catch(() => null),
  ]);
  if (board.error || !board.data || !catalog) return <DataNotice />;

  return (
    <>
      <PageHeading title={productionBoardArea.label}>
        <Link className="btn btn-secondary" href={fruitStockArea.href}>
          {fruitStockArea.label}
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

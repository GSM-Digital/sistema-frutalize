import { FinanceBoard } from "@/components/finance/finance-board";
import { DataNotice, PageHeading } from "@/components/inventory/ui";
import { getAccess } from "@/lib/auth";
import { loadFinanceBoardData } from "@/lib/finance/load";
import { parseFinanceFilters } from "@/lib/finance/statement";
import type { SearchParams } from "@/lib/inventory/types";
import { businessDate } from "@/lib/inventory/validation";

export const instant = false;

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const search = await searchParams;
  const today = businessDate();
  const {
    finance,
    commercial,
    lots,
    lotLinks,
    pricing,
    costSettings,
    suggestedPackVolume,
    aiConfigured,
  } = await loadFinanceBoardData(access);
  if (!finance) return <DataNotice />;
  return (
    <>
      <PageHeading title="Financeiro" />
      <FinanceBoard
        finance={finance}
        commercial={commercial}
        lots={lots}
        lotLinks={lotLinks}
        pricing={pricing}
        costSettings={costSettings}
        suggestedPackVolume={suggestedPackVolume}
        aiConfigured={aiConfigured}
        today={today}
        filters={parseFinanceFilters(search, today)}
        search={search}
        documentBasePath="/dashboard/gestao/documento"
      />
    </>
  );
}

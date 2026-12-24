"use client";

import { FinanceBoard } from "@/components/finance/finance-board";
import { parseFinanceFilters } from "@/lib/finance/statement";
import type { Json } from "@/lib/inventory/types";
import { businessDate } from "@/lib/inventory/validation";

type Snapshot = Record<string, Json | undefined>;

export function FinanceOverview({
  snapshot,
  commercial,
  documentBasePath = "/gestao/documento",
}: {
  snapshot: Snapshot;
  commercial?: Snapshot | null;
  documentBasePath?: string;
}) {
  const today = businessDate();
  return (
    <FinanceBoard
      finance={snapshot}
      commercial={commercial}
      lots={[]}
      pricing={[]}
      suggestedPackVolume={0}
      aiConfigured={false}
      today={today}
      filters={parseFinanceFilters({}, today)}
      search={{}}
      documentBasePath={documentBasePath}
      path="/gestao/finance"
    />
  );
}

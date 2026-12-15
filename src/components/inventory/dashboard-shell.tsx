"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function DashboardShell({ children }: { children: ReactNode }) {
  // Next.js can keep the previous page mounted and hidden during navigation.
  const assistantPage = usePathname() === "/dashboard/assistente";

  return (
    <div className="app-shell" data-assistant-page={assistantPage || undefined}>
      {children}
    </div>
  );
}

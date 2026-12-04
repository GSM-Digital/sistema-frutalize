import { getAccess } from "@/lib/auth";
import { catalogOptions } from "@/lib/inventory/queries";
import { businessDate, businessDateTime } from "@/lib/inventory/validation";
import { ReceiptForm } from "@/components/inventory/forms";
import { DataNotice, PageHeading } from "@/components/inventory/ui";
export const instant = false;
export default async function NewReceiptPage() {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const options = await catalogOptions(access.supabase).catch(() => null);
  if (!options) return <DataNotice />;
  return (
    <div className="receipt-page layout-stack">
      <PageHeading
        title="Recebimento de mercadoria"
        description="Registre a entrada, a conferência e o custo do material recebido."
      />
      <ReceiptForm
        options={options}
        requestId={crypto.randomUUID()}
        now={businessDateTime()}
        today={businessDate()}
      />
    </div>
  );
}

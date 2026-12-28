import { getReceivingDispatchAccess } from "@/lib/auth";
import { catalogOptions, paymentCatalogOptions } from "@/lib/inventory/queries";
import { businessDate, businessDateTime } from "@/lib/inventory/validation";
import { ReceiptForm } from "@/components/inventory/forms";
import { DataNotice, PageHeading } from "@/components/inventory/ui";
export const instant = false;
export const maxDuration = 60;
export default async function NewReceiptPage() {
  const access = await getReceivingDispatchAccess();
  if (access.status !== "ready") return null;
  const [options, payments] = await Promise.all([
    catalogOptions(access.supabase).catch(() => null),
    paymentCatalogOptions(access.supabase).catch(() => ({
      accounts: [],
      methods: [],
    })),
  ]);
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
        paymentMethods={payments.methods}
        accounts={payments.accounts}
      />
    </div>
  );
}

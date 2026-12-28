import { getReceivingDispatchAccess } from "@/lib/auth";
import {
  dispatchCustomerOptions,
  dispatchStockOptions,
  paymentCatalogOptions,
} from "@/lib/inventory/queries";
import { businessDate } from "@/lib/inventory/validation";
import { loadFinanceBoardData } from "@/lib/finance/load";
import { DispatchForm } from "@/components/inventory/dispatch-form";
import { DataNotice, PageHeading } from "@/components/inventory/ui";
import type { DispatchStockOption } from "@/lib/inventory/dispatch";

export const instant = false;

export default async function NewDispatchPage() {
  const access = await getReceivingDispatchAccess();
  if (access.status !== "ready") return null;
  const today = businessDate();
  const isAdmin = access.member.role === "admin";
  const [stock, customers, finance, pricesResult, payments] = await Promise.all(
    [
      dispatchStockOptions(access.supabase, today).catch(() => null),
      dispatchCustomerOptions(access.supabase).catch(() => null),
      isAdmin ? loadFinanceBoardData(access) : Promise.resolve(null),
      access.supabase
        .from("finance_product_prices")
        .select("variant_id,sale_price")
        .then((result) => (result.error ? { data: [] } : result)),
      paymentCatalogOptions(access.supabase).catch(() => ({
        accounts: [],
        methods: [],
      })),
    ],
  );
  if (!stock || !customers) return <DataNotice />;

  const pricingByVariant = new Map(
    (finance?.pricing ?? []).map((row) => [row.variantId, row]),
  );
  const savedPriceByVariant = new Map(
    (pricesResult.data ?? []).flatMap((row) =>
      row.sale_price !== null && Number(row.sale_price) > 0
        ? [[row.variant_id, Number(row.sale_price)] as const]
        : [],
    ),
  );
  const options: DispatchStockOption[] = stock.map((item) => {
    const pricing = pricingByVariant.get(item.variantId);
    const savedPrice = savedPriceByVariant.get(item.variantId) ?? null;
    const suggestedPrice =
      pricing?.suggestedPrice !== null &&
      pricing?.suggestedPrice !== undefined &&
      pricing.suggestedPrice > 0
        ? pricing.suggestedPrice
        : pricing?.salePrice !== null &&
            pricing?.salePrice !== undefined &&
            pricing.salePrice > 0
          ? pricing.salePrice
          : null;
    const salePrice = savedPrice ?? suggestedPrice;
    return {
      ...item,
      savedPrice,
      suggestedPrice,
      salePrice,
      priceSource: savedPrice ? "saved" : salePrice ? "suggested" : "missing",
    };
  });

  return (
    <div className="receipt-page layout-stack">
      <PageHeading
        title="Despachar mercadoria"
        description="Envie as polpas prontas, baixe o estoque e registre a venda."
      />
      <DispatchForm
        options={options}
        customers={customers}
        requestId={crypto.randomUUID()}
        today={today}
        paymentMethods={payments.methods}
        accounts={payments.accounts}
      />
    </div>
  );
}

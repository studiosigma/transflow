import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";
import { PoDetailView } from "@/components/modules/purchase-orders/po-detail-view";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  listAllActiveCustomerContacts,
  listCustomers,
} from "@/services/customer.service";
import { listProducts } from "@/services/product-price.service";
import { getPurchaseOrderDetail } from "@/services/purchase-order.service";
import { getCompanySettings, listTaxRates } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function PurchaseOrderDetailPage({
  params,
}: {
  params: Promise<{ poId: string }>;
}) {
  const { poId } = await params;
  const session = await requirePageSession();

  if (!getNavigationAccess(session).purchaseOrders) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Customer PO Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access Customer PO pricing or totals.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  let detail;
  try {
    detail = await getPurchaseOrderDetail(supabase, session, poId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const canManage = hasPermission(session, "po.manage");
  const canCancelFinal = hasPermission(session, "document.cancel_final");

  const [customers, contacts, products, taxRates, settings] = await Promise.all([
    listCustomers(supabase, session, { includeArchived: true }),
    listAllActiveCustomerContacts(supabase, session),
    listProducts(supabase, session, { includeArchived: false }),
    listTaxRates(supabase, session),
    getCompanySettings(supabase, session),
  ]);

  return (
    <PoDetailView
      detail={detail}
      customers={customers}
      contacts={contacts}
      products={products}
      taxRates={taxRates}
      defaultTaxRateId={settings.defaultTaxRateId}
      taxCalculationMode={settings.taxCalculationMode}
      defaultPaymentTermsDays={settings.defaultPaymentTermsDays}
      canManage={canManage}
      canCancelFinal={canCancelFinal}
    />
  );
}

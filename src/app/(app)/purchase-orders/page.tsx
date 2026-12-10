import { ShieldAlert } from "lucide-react";
import { PurchaseOrdersList } from "@/components/modules/purchase-orders/purchase-orders-list";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  listAllActiveCustomerContacts,
  listCustomers,
} from "@/services/customer.service";
import { listProducts } from "@/services/product-price.service";
import { listPurchaseOrders } from "@/services/purchase-order.service";
import { listQuotations } from "@/services/quotation.service";
import { getCompanySettings, listTaxRates } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function PurchaseOrdersPage() {
  const session = await requirePageSession();

  if (!getNavigationAccess(session).purchaseOrders) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Customer PO Financial View Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts process fulfillment through Sales Orders and
            Deliveries without pricing visibility.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const canManage = hasPermission(session, "po.manage");

  const [
    purchaseOrders,
    approvedQuotations,
    customers,
    contacts,
    products,
    taxRates,
    settings,
  ] = await Promise.all([
    listPurchaseOrders(supabase, session),
    canManage
      ? listQuotations(supabase, session, { status: "approved" })
      : Promise.resolve([]),
    listCustomers(supabase, session, { includeArchived: false }),
    listAllActiveCustomerContacts(supabase, session),
    listProducts(supabase, session, { includeArchived: false }),
    listTaxRates(supabase, session),
    getCompanySettings(supabase, session),
  ]);

  return (
    <PurchaseOrdersList
      purchaseOrders={purchaseOrders}
      approvedQuotations={approvedQuotations}
      customers={customers}
      contacts={contacts}
      products={products}
      taxRates={taxRates}
      defaultTaxRateId={settings.defaultTaxRateId}
      taxCalculationMode={settings.taxCalculationMode}
      defaultPaymentTermsDays={settings.defaultPaymentTermsDays}
      currency={session.company.defaultCurrency}
      canManage={canManage}
    />
  );
}

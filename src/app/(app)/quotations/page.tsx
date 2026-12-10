import { ShieldAlert } from "lucide-react";
import { QuotationsList } from "@/components/modules/quotations/quotations-list";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  listAllActiveCustomerContacts,
  listCustomers,
} from "@/services/customer.service";
import { listProducts } from "@/services/product-price.service";
import { listQuotations } from "@/services/quotation.service";
import { getCompanySettings, listTaxRates } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function QuotationsPage() {
  const session = await requirePageSession();

  if (!getNavigationAccess(session).quotations && session.user.role !== "finance") {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Quotations Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access commercial price proposals.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const canManage = hasPermission(session, "quotation.manage");

  const [quotations, customers, contacts, products, taxRates, settings] =
    await Promise.all([
      listQuotations(supabase, session),
      listCustomers(supabase, session, { includeArchived: false }),
      listAllActiveCustomerContacts(supabase, session),
      listProducts(supabase, session, { includeArchived: false }),
      listTaxRates(supabase, session),
      getCompanySettings(supabase, session),
    ]);

  return (
    <QuotationsList
      quotations={quotations}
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

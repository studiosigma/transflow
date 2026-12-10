import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";
import { QuotationDetailView } from "@/components/modules/quotations/quotation-detail-view";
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
import { getQuotationDetail } from "@/services/quotation.service";
import { getCompanySettings, listTaxRates } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function QuotationDetailPage({
  params,
}: {
  params: Promise<{ quotationId: string }>;
}) {
  const { quotationId } = await params;
  const session = await requirePageSession();

  if (!getNavigationAccess(session).quotations && session.user.role !== "finance") {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Quotation Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access commercial quotations.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  let detail;
  try {
    detail = await getQuotationDetail(supabase, session, quotationId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const canManage = hasPermission(session, "quotation.manage");
  const [customers, contacts, products, taxRates, settings] = await Promise.all([
    listCustomers(supabase, session, { includeArchived: true }),
    listAllActiveCustomerContacts(supabase, session),
    listProducts(supabase, session, { includeArchived: false }),
    listTaxRates(supabase, session),
    getCompanySettings(supabase, session),
  ]);

  return (
    <QuotationDetailView
      detail={detail}
      customers={customers}
      contacts={contacts}
      products={products}
      taxRates={taxRates}
      defaultTaxRateId={settings.defaultTaxRateId}
      taxCalculationMode={settings.taxCalculationMode}
      defaultPaymentTermsDays={settings.defaultPaymentTermsDays}
      canManage={canManage}
    />
  );
}

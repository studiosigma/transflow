import { ShieldAlert } from "lucide-react";
import type { EligibleInvoiceForTax } from "@/components/modules/tax-invoices/tax-invoice-uploader";
import { TaxInvoicesList } from "@/components/modules/tax-invoices/tax-invoices-list";
import { Alert } from "@/components/ui/alert";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listInvoices } from "@/services/invoice.service";
import { listTaxInvoices } from "@/services/tax-invoice.service";

export const dynamic = "force-dynamic";

export default async function TaxInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ invoiceId?: string }>;
}) {
  const query = await searchParams;
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">
            Access Restricted: Tax Invoice Module
          </p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access Faktur Pajak or financial tax
            documents per Business Rule 1.4.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [taxInvoices, invoices] = await Promise.all([
    listTaxInvoices(supabase, session),
    listInvoices(supabase, session),
  ]);

  const activeInvSet = new Set(
    taxInvoices.filter((t) => t.status === "active").map((t) => t.invoiceId),
  );

  const eligibleInvoices: EligibleInvoiceForTax[] = invoices
    .filter((i) => i.status !== "draft" && i.status !== "cancelled")
    .map((i) => ({
      id: i.id,
      invoiceNumber: i.invoiceNumber,
      poNumber: i.poNumber,
      customerName: i.customerName,
      invoiceDate: i.invoiceDate,
      taxBase: i.taxBase,
      taxTotal: i.taxTotal,
      hasActiveTaxInvoice: activeInvSet.has(i.id),
    }));

  return (
    <TaxInvoicesList
      taxInvoices={taxInvoices}
      eligibleInvoices={eligibleInvoices}
      initialInvoiceId={query.invoiceId}
      canManage={hasPermission(session, "tax_invoice.manage")}
    />
  );
}

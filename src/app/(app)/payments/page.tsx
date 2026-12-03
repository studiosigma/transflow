import { ShieldAlert } from "lucide-react";
import type { PayableInvoiceOption } from "@/components/modules/payments/payment-recorder";
import { PaymentsWorkspace } from "@/components/modules/payments/payments-workspace";
import { Alert } from "@/components/ui/alert";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listInvoices } from "@/services/invoice.service";
import { listPayments } from "@/services/payment.service";
import { listReceipts } from "@/services/receipt.service";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; invoiceId?: string }>;
}) {
  const query = await searchParams;
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Access Restricted: Payments Module</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access payments or Kwitansi per Business
            Rule 1.4.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [payments, receipts, invoices] = await Promise.all([
    listPayments(supabase, session),
    listReceipts(supabase, session),
    listInvoices(supabase, session),
  ]);

  const payableInvoices: PayableInvoiceOption[] = invoices
    .filter(
      (i) =>
        i.status !== "draft" &&
        i.status !== "cancelled" &&
        Number(i.outstandingAmount) > 0,
    )
    .map((i) => ({
      id: i.id,
      invoiceNumber: i.invoiceNumber,
      poNumber: i.poNumber,
      customerName: i.customerName,
      currency: i.currency,
      dueDate: i.dueDate,
      netInvoiceTotal: i.netInvoiceTotal,
      paidTotal: i.paidTotal,
      outstandingAmount: i.outstandingAmount,
      effectiveStatus: i.effectiveStatus,
    }));

  return (
    <PaymentsWorkspace
      payments={payments}
      receipts={receipts}
      payableInvoices={payableInvoices}
      initialTab={query.tab === "receipts" ? "receipts" : "payments"}
      initialInvoiceId={query.invoiceId}
      canManagePayments={hasPermission(session, "payment.manage")}
      canManageReceipts={hasPermission(session, "receipt.manage")}
      defaultIssuerName={session.user.fullName}
    />
  );
}

import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";
import { InvoiceDetailView } from "@/components/modules/invoices/invoice-detail-view";
import { Alert } from "@/components/ui/alert";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getInvoiceDetail } from "@/services/invoice.service";

export const dynamic = "force-dynamic";

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const { invoiceId } = await params;
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">
            Access Restricted: Financial Billing Module
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();

  let detail;
  try {
    detail = await getInvoiceDetail(supabase, session, invoiceId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const [sjsRes, bastsRes, settingsRes, docsRes] = await Promise.all([
    supabase
      .from("delivery_orders")
      .select("id, sj_number, purchase_order_id")
      .eq("company_id", session.company.id)
      .eq("purchase_order_id", detail.invoice.purchaseOrderId)
      .neq("status", "cancelled")
      .returns<{ id: string; sj_number: string; purchase_order_id: string }[]>(),
    supabase
      .from("bast")
      .select("id, bast_number, purchase_order_id")
      .eq("company_id", session.company.id)
      .eq("purchase_order_id", detail.invoice.purchaseOrderId)
      .neq("status", "cancelled")
      .returns<
        { id: string; bast_number: string; purchase_order_id: string }[]
      >(),
    supabase
      .from("settings")
      .select(
        "require_delivery_before_invoice, allow_over_invoice_with_override",
      )
      .eq("company_id", session.company.id)
      .maybeSingle<{
        require_delivery_before_invoice: boolean;
        allow_over_invoice_with_override: boolean;
      }>(),
    supabase
      .from("documents")
      .select("id, document_type, file_name")
      .eq("company_id", session.company.id)
      .eq("purchase_order_id", detail.invoice.purchaseOrderId)
      .eq("is_archived", false)
      .in("document_type", ["customer_po", "delivery_receipt"])
      .returns<{ id: string; document_type: string; file_name: string }[]>(),
  ]);

  return (
    <InvoiceDetailView
      detail={detail}
      sjs={(sjsRes.data ?? []).map((s) => ({
        id: s.id,
        number: s.sj_number,
        purchaseOrderId: s.purchase_order_id,
      }))}
      basts={(bastsRes.data ?? []).map((b) => ({
        id: b.id,
        number: b.bast_number,
        purchaseOrderId: b.purchase_order_id,
      }))}
      billingDocs={(docsRes.data ?? []).map((d) => ({
        id: d.id,
        documentType: d.document_type,
        fileName: d.file_name,
      }))}
      companyName={session.company.legalName ?? session.company.name}
      bankAccounts={session.company.bankAccounts}
      requireDeliveryBeforeInvoice={
        settingsRes.data?.require_delivery_before_invoice ?? true
      }
      allowOverInvoiceWithOverride={
        settingsRes.data?.allow_over_invoice_with_override ?? true
      }
      canManageInvoices={hasPermission(session, "invoice.manage")}
      canManageAdjustments={hasPermission(session, "adjustment_note.manage")}
      canManageTaxInvoices={hasPermission(session, "tax_invoice.manage")}
      canOverrideQty={hasPermission(session, "invoice.override_qty")}
      canOverridePrice={hasPermission(session, "invoice.override_price")}
      canCancelFinal={hasPermission(session, "document.cancel_final")}
    />
  );
}

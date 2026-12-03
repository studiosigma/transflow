import { ShieldAlert } from "lucide-react";
import type {
  EligiblePoForInvoice,
  EligibleRefDoc,
} from "@/components/modules/invoices/invoice-builder";
import { InvoicesWorkspace } from "@/components/modules/invoices/invoices-workspace";
import { Alert } from "@/components/ui/alert";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listAdjustmentNotes } from "@/services/adjustment-note.service";
import {
  getPoInvoiceAvailability,
  listInvoices,
} from "@/services/invoice.service";
import { listProformaInvoices } from "@/services/proforma.service";

export const dynamic = "force-dynamic";

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    poId?: string;
    sjId?: string;
    bastId?: string;
  }>;
}) {
  const query = await searchParams;
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">
            Access Restricted: Financial Billing Module
          </p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access Invoices, Proforma Invoices, or
            Credit/Debit Notes per Business Rule 1.4.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const canManageInvoices = hasPermission(session, "invoice.manage");
  const canManageAdjustments = hasPermission(session, "adjustment_note.manage");
  const canOverrideQty = hasPermission(session, "invoice.override_qty");
  const canOverridePrice = hasPermission(session, "invoice.override_price");
  const canCancelFinal = hasPermission(session, "document.cancel_final");

  const [invoices, proformas, adjustmentNotes, poRowsRes, sjRowsRes, bastRowsRes] =
    await Promise.all([
      listInvoices(supabase, session),
      listProformaInvoices(supabase, session),
      listAdjustmentNotes(supabase, session),
      supabase
        .from("purchase_orders")
        .select(
          "id, po_number, external_po_number, customer_id, payment_terms_label, payment_terms_days, grand_total, status",
        )
        .eq("company_id", session.company.id)
        .in("status", ["verified", "processing", "partial", "completed"])
        .order("created_at", { ascending: false })
        .returns<
          {
            id: string;
            po_number: string;
            external_po_number: string | null;
            customer_id: string;
            payment_terms_label: string;
            payment_terms_days: number;
            grand_total: string | number;
            status: string;
          }[]
        >(),
      supabase
        .from("delivery_orders")
        .select("id, sj_number, purchase_order_id")
        .eq("company_id", session.company.id)
        .neq("status", "cancelled")
        .returns<{ id: string; sj_number: string; purchase_order_id: string }[]>(),
      supabase
        .from("bast")
        .select("id, bast_number, purchase_order_id")
        .eq("company_id", session.company.id)
        .neq("status", "cancelled")
        .returns<
          { id: string; bast_number: string; purchase_order_id: string }[]
        >(),
    ]);

  const poRows = poRowsRes.data ?? [];
  const custIds = Array.from(new Set(poRows.map((p) => p.customer_id)));
  const { data: custRows } =
    custIds.length > 0
      ? await supabase
          .from("customers")
          .select("id, company_name")
          .eq("company_id", session.company.id)
          .in("id", custIds)
          .returns<{ id: string; company_name: string }[]>()
      : { data: [] };

  const custMap = new Map(
    (custRows ?? []).map((c) => [c.id, c.company_name]),
  );

  const eligiblePos: EligiblePoForInvoice[] = poRows.map((p) => ({
    id: p.id,
    poNumber: p.po_number,
    externalPoNumber: p.external_po_number,
    customerName: custMap.get(p.customer_id) ?? "Customer",
    paymentTermsLabel: p.payment_terms_label,
    paymentTermsDays: p.payment_terms_days,
    grandTotal: String(p.grand_total),
    status: p.status,
  }));

  const sjs: EligibleRefDoc[] = (sjRowsRes.data ?? []).map((s) => ({
    id: s.id,
    number: s.sj_number,
    purchaseOrderId: s.purchase_order_id,
  }));

  const basts: EligibleRefDoc[] = (bastRowsRes.data ?? []).map((b) => ({
    id: b.id,
    number: b.bast_number,
    purchaseOrderId: b.purchase_order_id,
  }));

  const initialTab =
    query.tab === "proformas"
      ? "proformas"
      : query.tab === "adjustments"
        ? "adjustments"
        : "invoices";

  const matchedBast = basts.find((b) => b.id === query.bastId);
  const matchedSj = sjs.find((s) => s.id === query.sjId);
  const selectedInitialPoId =
    matchedBast?.purchaseOrderId ??
    matchedSj?.purchaseOrderId ??
    (query.poId && eligiblePos.some((p) => p.id === query.poId)
      ? query.poId
      : eligiblePos[0]?.id);

  let initialAvailability = null;
  if (canManageInvoices && selectedInitialPoId) {
    try {
      initialAvailability = await getPoInvoiceAvailability(
        supabase,
        session,
        selectedInitialPoId,
      );
    } catch {
      initialAvailability = null;
    }
  }

  return (
    <InvoicesWorkspace
      invoices={invoices}
      proformas={proformas}
      adjustmentNotes={adjustmentNotes}
      eligiblePos={eligiblePos}
      sjs={sjs}
      basts={basts}
      initialTab={initialTab}
      initialPoId={query.poId}
      initialSjId={query.sjId}
      initialBastId={query.bastId}
      initialAvailability={initialAvailability}
      canManageInvoices={canManageInvoices}
      canManageAdjustments={canManageAdjustments}
      canOverrideQty={canOverrideQty}
      canOverridePrice={canOverridePrice}
      canCancelFinal={canCancelFinal}
    />
  );
}

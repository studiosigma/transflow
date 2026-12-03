import type {
  EligibleServicePoForBast,
  EligibleSjForBast,
} from "@/components/modules/bast/bast-builder";
import { BastWorkspace } from "@/components/modules/bast/bast-workspace";
import type {
  PoSummaryOption,
  SjSummaryOption,
} from "@/components/modules/bast/delivery-receipt-builder";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getBastAvailabilityForSuratJalan,
  getServiceBastAvailabilityForPo,
  listBasts,
} from "@/services/bast.service";
import { listDeliveryOrders } from "@/services/delivery.service";
import { listDeliveryReceipts } from "@/services/delivery-receipt.service";

export const dynamic = "force-dynamic";

export default async function BastPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    sjId?: string;
    poId?: string;
    receiptPoId?: string;
    receiptSjId?: string;
    receiptBastId?: string;
  }>;
}) {
  const query = await searchParams;
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();

  const canManageBast = hasPermission(session, "bast.manage");
  const canManageReceipts = hasPermission(session, "delivery_receipt.manage");
  const canCancelFinal = hasPermission(session, "document.cancel_final");

  const [basts, deliveryReceipts, deliveryOrders, poViewRes] =
    await Promise.all([
      listBasts(supabase, session),
      listDeliveryReceipts(supabase, session),
      listDeliveryOrders(supabase, session),
      // Price-free v_warehouse_po_items keeps Warehouse role strictly isolated from financial PO fields
      supabase
        .from("v_warehouse_po_items")
        .select(
          "purchase_order_id, po_number, external_po_number, po_status, customer_id, shipping_address, item_type_snapshot",
        )
        .eq("company_id", session.company.id)
        .in("po_status", ["verified", "processing", "partial"])
        .returns<
          {
            purchase_order_id: string;
            po_number: string;
            external_po_number: string | null;
            po_status: string;
            customer_id: string;
            shipping_address: string;
            item_type_snapshot: string;
          }[]
        >(),
    ]);

  const poRows = poViewRes.data ?? [];
  const custIds = Array.from(new Set(poRows.map((r) => r.customer_id)));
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

  const poOptionsMap = new Map<string, PoSummaryOption>();
  const servicePosMap = new Map<string, EligibleServicePoForBast>();

  for (const r of poRows) {
    const custName = custMap.get(r.customer_id) ?? "Customer";
    if (!poOptionsMap.has(r.purchase_order_id)) {
      poOptionsMap.set(r.purchase_order_id, {
        id: r.purchase_order_id,
        poNumber: r.po_number,
        externalPoNumber: r.external_po_number,
        customerName: custName,
      });
    }
    if (
      r.item_type_snapshot === "service" &&
      !servicePosMap.has(r.purchase_order_id)
    ) {
      servicePosMap.set(r.purchase_order_id, {
        id: r.purchase_order_id,
        poNumber: r.po_number,
        externalPoNumber: r.external_po_number,
        customerName: custName,
        shippingAddress: r.shipping_address,
        status: r.po_status,
      });
    }
  }

  const eligibleSjsForBast: EligibleSjForBast[] = deliveryOrders
    .filter(
      (d) =>
        d.status === "delivered" ||
        d.status === "partial" ||
        d.status === "completed",
    )
    .map((d) => ({
      id: d.id,
      sjNumber: d.sjNumber,
      purchaseOrderId: d.purchaseOrderId,
      poNumber: d.poNumber,
      customerName: d.customerName,
      shippingAddress: d.shippingAddress,
      status: d.status,
    }));

  const sjOptions: SjSummaryOption[] = deliveryOrders
    .filter((d) => d.status !== "cancelled")
    .map((d) => ({
      id: d.id,
      sjNumber: d.sjNumber,
      purchaseOrderId: d.purchaseOrderId,
    }));

  const eligibleServicePos = Array.from(servicePosMap.values());
  const poOptions = Array.from(poOptionsMap.values());

  const initialTab =
    query.tab === "receipts" ||
    query.receiptPoId ||
    query.receiptSjId ||
    query.receiptBastId
      ? "receipts"
      : "bast";

  const initialBastMode: "surat_jalan" | "service_po" =
    query.poId && !query.sjId && eligibleServicePos.some((p) => p.id === query.poId)
      ? "service_po"
      : eligibleSjsForBast.length > 0 || query.sjId
        ? "surat_jalan"
        : "service_po";

  const initialSourceId =
    initialBastMode === "surat_jalan"
      ? (query.sjId ?? eligibleSjsForBast[0]?.id)
      : (query.poId ?? eligibleServicePos[0]?.id);

  let initialBastAvailability = null;
  if (canManageBast && initialSourceId) {
    try {
      initialBastAvailability =
        initialBastMode === "surat_jalan"
          ? await getBastAvailabilityForSuratJalan(
              supabase,
              session,
              initialSourceId,
            )
          : await getServiceBastAvailabilityForPo(
              supabase,
              session,
              initialSourceId,
            );
    } catch {
      initialBastAvailability = null;
    }
  }

  return (
    <BastWorkspace
      basts={basts}
      deliveryReceipts={deliveryReceipts}
      eligibleSjsForBast={eligibleSjsForBast}
      eligibleServicePos={eligibleServicePos}
      poOptions={poOptions}
      sjOptions={sjOptions}
      initialTab={initialTab}
      initialSjId={query.sjId}
      initialPoId={query.poId}
      initialReceiptPoId={query.receiptPoId}
      initialReceiptSjId={query.receiptSjId}
      initialReceiptBastId={query.receiptBastId}
      initialBastMode={initialBastMode}
      initialBastAvailability={initialBastAvailability}
      defaultIssuerName={session.user.fullName}
      canManageBast={canManageBast}
      canManageReceipts={canManageReceipts}
      canCancelFinal={canCancelFinal}
    />
  );
}

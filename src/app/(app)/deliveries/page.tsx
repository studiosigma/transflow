import { DeliveriesList } from "@/components/modules/deliveries/deliveries-list";
import type {
  EligiblePoForDelivery,
  EligibleSoForDelivery,
} from "@/components/modules/deliveries/delivery-builder";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getPoDeliveryAvailability,
  listDeliveryOrders,
} from "@/services/delivery.service";
import { listSalesOrders } from "@/services/sales-order.service";

export const dynamic = "force-dynamic";

export default async function DeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ poId?: string; soId?: string }>;
}) {
  const { poId, soId } = await searchParams;
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();

  const canManage = hasPermission(session, "delivery.manage");
  const canOverrideQty = hasPermission(session, "delivery.override_qty");

  const [deliveries, salesOrders, settingsRes] = await Promise.all([
    listDeliveryOrders(supabase, session),
    listSalesOrders(supabase, session),
    supabase
      .from("settings")
      .select("allow_over_delivery_with_override")
      .eq("company_id", session.company.id)
      .maybeSingle<{ allow_over_delivery_with_override: boolean }>(),
  ]);

  const eligibleSos: EligibleSoForDelivery[] = salesOrders
    .filter((so) => so.status === "confirmed" || so.status === "processing")
    .map((so) => ({
      id: so.id,
      soNumber: so.soNumber,
      purchaseOrderId: so.purchaseOrderId,
      shippingAddress: so.shippingAddress,
      status: so.status,
    }));

  let eligiblePos: EligiblePoForDelivery[] = [];
  if (canManage) {
    // Use price-free v_warehouse_po_items so Warehouse role never touches PO monetary columns
    const { data: poViewRows } = await supabase
      .from("v_warehouse_po_items")
      .select(
        "purchase_order_id, po_number, external_po_number, po_status, customer_id, shipping_address",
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
        }[]
      >();

    const rows = poViewRows ?? [];
    const custIds = Array.from(new Set(rows.map((r) => r.customer_id)));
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
    const poMap = new Map<string, EligiblePoForDelivery>();
    for (const r of rows) {
      if (!poMap.has(r.purchase_order_id)) {
        poMap.set(r.purchase_order_id, {
          id: r.purchase_order_id,
          poNumber: r.po_number,
          externalPoNumber: r.external_po_number,
          customerName: custMap.get(r.customer_id) ?? "Customer",
          shippingAddress: r.shipping_address,
          status: r.po_status,
        });
      }
    }
    eligiblePos = Array.from(poMap.values());
  }

  const matchedSo = eligibleSos.find((s) => s.id === soId);
  const initialSelectedPoId =
    matchedSo?.purchaseOrderId ??
    (poId && eligiblePos.some((p) => p.id === poId)
      ? poId
      : eligiblePos[0]?.id);

  let initialAvailability = null;
  if (canManage && initialSelectedPoId) {
    try {
      initialAvailability = await getPoDeliveryAvailability(
        supabase,
        session,
        initialSelectedPoId,
      );
    } catch {
      initialAvailability = null;
    }
  }

  return (
    <DeliveriesList
      deliveries={deliveries}
      eligiblePos={eligiblePos}
      eligibleSos={eligibleSos}
      initialPoId={poId}
      initialSoId={soId}
      initialAvailability={initialAvailability}
      canManage={canManage}
      canOverrideQty={canOverrideQty}
      allowOverridePolicy={
        settingsRes.data?.allow_over_delivery_with_override ?? true
      }
    />
  );
}

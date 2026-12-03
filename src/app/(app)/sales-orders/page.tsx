import {
  type PoOptionForSoOrPr,
  SalesOrdersWorkspace,
} from "@/components/modules/sales-orders/sales-orders-workspace";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listPurchaseRequests } from "@/services/purchase-request.service";
import { listSalesOrders } from "@/services/sales-order.service";

export const dynamic = "force-dynamic";

export default async function SalesOrdersPage() {
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();
  const showPricing = canViewPricing(session.user.role);
  const canManageSo = hasPermission(session, "so.manage");
  const canCreatePr =
    session.user.role === "admin" ||
    session.user.role === "sales" ||
    session.user.role === "warehouse";

  const [salesOrders, purchaseRequests] = await Promise.all([
    listSalesOrders(supabase, session),
    listPurchaseRequests(supabase, session),
  ]);

  let eligiblePos: PoOptionForSoOrPr[] = [];
  if (canManageSo || canCreatePr) {
    // Query non-financial columns / v_warehouse_po_items so Warehouse never reads PO monetary fields
    const { data: poItemsView } = await supabase
      .from("v_warehouse_po_items")
      .select(
        "purchase_order_id, po_number, external_po_number, po_status, customer_id, shipping_address, purchase_order_item_id, sku_snapshot, product_name_snapshot, unit_snapshot, ordered_qty",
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
          purchase_order_item_id: string;
          sku_snapshot: string;
          product_name_snapshot: string;
          unit_snapshot: string;
          ordered_qty: string | number;
        }[]
      >();

    const rows = poItemsView ?? [];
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
    const grouped = new Map<string, PoOptionForSoOrPr>();

    for (const row of rows) {
      let entry = grouped.get(row.purchase_order_id);
      if (!entry) {
        entry = {
          id: row.purchase_order_id,
          poNumber: row.po_number,
          externalPoNumber: row.external_po_number,
          customerName: custMap.get(row.customer_id) ?? "Customer",
          shippingAddress: row.shipping_address,
          status: row.po_status,
          items: [],
        };
        grouped.set(row.purchase_order_id, entry);
      }
      entry.items.push({
        purchaseOrderItemId: row.purchase_order_item_id,
        sku: row.sku_snapshot,
        productName: row.product_name_snapshot,
        unit: row.unit_snapshot,
        orderedQty: Number(row.ordered_qty),
      });
    }

    eligiblePos = Array.from(grouped.values());
  }

  return (
    <SalesOrdersWorkspace
      salesOrders={salesOrders}
      purchaseRequests={purchaseRequests}
      eligiblePos={eligiblePos}
      canManageSo={canManageSo}
      canCreatePr={canCreatePr}
      showPricing={showPricing}
    />
  );
}

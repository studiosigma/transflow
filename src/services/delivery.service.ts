import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import {
  assertPermission,
  assertRole,
  canViewPricing,
} from "@/lib/auth/permissions";
import { roundMoney, roundQty, toDecimal } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  QuantityExceededError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  deliveryOrderCreateSchema,
  deliveryStatusTransitionSchema,
} from "@/lib/validators/delivery";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import type {
  DeliveryOrderDetailData,
  DeliveryOrderLineItemRecord,
  DeliveryOrderRecord,
  DeliveryStatus,
  PoDeliveryFulfillmentStatus,
  PoItemDeliveryAvailability,
  PoStatus,
  ProductItemType,
  SalesOrderStatus,
  UserSessionContext,
} from "@/types/domain";

const DELIVERY_ALLOWED_TRANSITIONS: Record<
  DeliveryStatus,
  readonly DeliveryStatus[]
> = {
  draft: ["prepared", "delivered", "cancelled"],
  prepared: ["delivered", "cancelled"],
  delivered: ["partial", "completed", "cancelled"],
  partial: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const ALLOCATED_STATUSES = new Set<DeliveryStatus>([
  "prepared",
  "delivered",
  "partial",
  "completed",
]);

const DELIVERED_STATUSES = new Set<DeliveryStatus>([
  "delivered",
  "partial",
  "completed",
]);

export function assertDeliveryTransition(
  currentStatus: DeliveryStatus,
  nextStatus: DeliveryStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Surat Jalan is already in '${currentStatus}' status.`,
    );
  }
  const allowed = DELIVERY_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Surat Jalan from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

export interface PoItemBaseForDelivery {
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  orderedQty: string | number;
}

export interface ExistingDeliveryAllocationRow {
  deliveryOrderId: string;
  status: DeliveryStatus;
  purchaseOrderItemId: string;
  quantity: string | number;
}

/**
 * Computes exact per-SKU ordered, allocated, delivered, and remaining quantities,
 * plus overall PO delivery fulfillment status (`pending` | `partial` | `completed`).
 */
export function computePoDeliveryAvailability(
  poItems: readonly PoItemBaseForDelivery[],
  deliveryRows: readonly ExistingDeliveryAllocationRow[],
  excludeDeliveryOrderId?: string,
): {
  deliveryStatus: PoDeliveryFulfillmentStatus;
  items: PoItemDeliveryAvailability[];
} {
  const allocatedMap = new Map<string, Decimal>();
  const deliveredMap = new Map<string, Decimal>();

  for (const row of deliveryRows) {
    if (excludeDeliveryOrderId && row.deliveryOrderId === excludeDeliveryOrderId) {
      continue;
    }
    const qty = toDecimal(row.quantity, "delivery_qty");
    if (ALLOCATED_STATUSES.has(row.status)) {
      allocatedMap.set(
        row.purchaseOrderItemId,
        (allocatedMap.get(row.purchaseOrderItemId) ?? new Decimal(0)).add(qty),
      );
    }
    if (DELIVERED_STATUSES.has(row.status)) {
      deliveredMap.set(
        row.purchaseOrderItemId,
        (deliveredMap.get(row.purchaseOrderItemId) ?? new Decimal(0)).add(qty),
      );
    }
  }

  let anyDelivered = false;
  let allGoodsDelivered = true;

  const items: PoItemDeliveryAvailability[] = poItems.map((poi) => {
    const ordered = roundQty(poi.orderedQty, "orderedQty");
    const allocated = roundQty(
      allocatedMap.get(poi.purchaseOrderItemId) ?? 0,
      "allocatedQty",
    );
    const delivered = roundQty(
      deliveredMap.get(poi.purchaseOrderItemId) ?? 0,
      "deliveredQty",
    );
    const rawRem = ordered.sub(allocated);
    const remaining = rawRem.gt(0) ? rawRem : new Decimal(0);

    if (delivered.gt(0)) {
      anyDelivered = true;
    }
    if (delivered.lt(ordered)) {
      allGoodsDelivered = false;
    }

    return {
      purchaseOrderItemId: poi.purchaseOrderItemId,
      lineNo: poi.lineNo,
      productId: poi.productId,
      skuSnapshot: poi.skuSnapshot,
      productNameSnapshot: poi.productNameSnapshot,
      unitSnapshot: poi.unitSnapshot,
      itemTypeSnapshot: poi.itemTypeSnapshot,
      orderedQty: ordered.toFixed(4),
      allocatedQty: allocated.toFixed(4),
      deliveredQty: delivered.toFixed(4),
      remainingQty: remaining.toFixed(4),
    };
  });

  let deliveryStatus: PoDeliveryFulfillmentStatus = "pending";
  if (items.length > 0 && allGoodsDelivered) {
    deliveryStatus = "completed";
  } else if (anyDelivered) {
    deliveryStatus = "partial";
  }

  return { deliveryStatus, items };
}

/**
 * Validates requested delivery line quantities against remaining PO quantities.
 * Rejects over-delivery unless `isOverride` is authorized and allowed by policy.
 */
export function validateDeliveryQuantities(
  requestedLines: readonly { purchaseOrderItemId: string; quantity: number }[],
  availabilityItems: readonly PoItemDeliveryAvailability[],
  options: {
    isOverride: boolean;
    overrideReason?: string | null;
    allowOverridePolicy: boolean;
  },
): { exceededRemaining: boolean } {
  const availabilityMap = new Map(
    availabilityItems.map((i) => [i.purchaseOrderItemId, i]),
  );
  const seen = new Set<string>();
  let exceededRemaining = false;

  for (const line of requestedLines) {
    if (seen.has(line.purchaseOrderItemId)) {
      throw new ValidationError(
        "Duplicate PO item line is not allowed on a single Surat Jalan.",
      );
    }
    seen.add(line.purchaseOrderItemId);

    const avail = availabilityMap.get(line.purchaseOrderItemId);
    if (!avail) {
      throw new NotFoundError(
        `PO item ${line.purchaseOrderItemId} does not belong to this Customer PO.`,
      );
    }

    const reqQty = roundQty(line.quantity, "delivery_quantity");
    if (reqQty.lte(0)) {
      throw new ValidationError(
        `Delivery quantity must be greater than zero for SKU ${avail.skuSnapshot}.`,
      );
    }

    const remQty = toDecimal(avail.remainingQty, "remainingQty");
    if (reqQty.gt(remQty)) {
      exceededRemaining = true;
      if (!options.isOverride) {
        throw new QuantityExceededError(
          `Quantity pengiriman melebihi sisa quantity PO/Sales Order yang tersedia (${avail.skuSnapshot}: diminta ${reqQty.toNumber()}, sisa ${remQty.toNumber()}).`,
          {
            purchaseOrderItemId: avail.purchaseOrderItemId,
            sku: avail.skuSnapshot,
            orderedQty: avail.orderedQty,
            allocatedQty: avail.allocatedQty,
            remainingQty: avail.remainingQty,
            requestedQty: reqQty.toFixed(4),
          },
        );
      }
    }
  }

  if (exceededRemaining && options.isOverride) {
    if (!options.allowOverridePolicy) {
      throw new ValidationError(
        "Company policy forbids over-delivery override.",
      );
    }
    if (!options.overrideReason || options.overrideReason.trim().length < 5) {
      throw new ValidationError(
        "Override reason (at least 5 characters) is mandatory for over-delivery.",
      );
    }
  }

  return { exceededRemaining };
}

const DOI_NON_FINANCIAL_COLS =
  "id, company_id, delivery_order_id, purchase_order_item_id, sales_order_item_id, line_no, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, quantity, notes";
const DOI_ALL_COLS = `${DOI_NON_FINANCIAL_COLS}, unit_price_snapshot`;

interface RawDoRow {
  id: string;
  company_id: string;
  sj_number: string;
  purchase_order_id: string;
  sales_order_id: string | null;
  customer_id: string;
  customer_contact_id: string | null;
  delivery_date: string;
  shipping_address: string;
  driver_name: string | null;
  vehicle_number: string | null;
  expedition_name: string | null;
  tracking_number: string | null;
  status: DeliveryStatus;
  is_override: boolean;
  override_reason: string | null;
  override_approved_by: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface RawDoItemRow {
  id: string;
  company_id: string;
  delivery_order_id: string;
  purchase_order_item_id: string;
  sales_order_item_id: string | null;
  line_no: number;
  product_id: string | null;
  sku_snapshot: string;
  product_name_snapshot: string;
  unit_snapshot: string;
  quantity: string | number;
  unit_price_snapshot?: string | number;
  notes: string | null;
}

function mapDoRow(
  row: RawDoRow,
  poMap: Map<string, { po_number: string; external_po_number: string | null }>,
  soMap: Map<string, string>,
  customerMap: Map<string, { company_name: string; customer_code: string }>,
  contactMap: Map<string, string>,
): DeliveryOrderRecord {
  const po = poMap.get(row.purchase_order_id);
  const cust = customerMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    sjNumber: row.sj_number,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    salesOrderId: row.sales_order_id,
    soNumber: row.sales_order_id ? (soMap.get(row.sales_order_id) ?? null) : null,
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    customerContactId: row.customer_contact_id,
    customerContactName: row.customer_contact_id
      ? (contactMap.get(row.customer_contact_id) ?? null)
      : null,
    deliveryDate: row.delivery_date,
    shippingAddress: row.shipping_address,
    driverName: row.driver_name,
    vehicleNumber: row.vehicle_number,
    expeditionName: row.expedition_name,
    trackingNumber: row.tracking_number,
    status: row.status,
    isOverride: row.is_override,
    overrideReason: row.override_reason,
    overrideApprovedBy: row.override_approved_by,
    dispatchedAt: row.dispatched_at,
    deliveredAt: row.delivered_at,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDoItemRow(
  row: RawDoItemRow,
  showPricing: boolean,
): DeliveryOrderLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    deliveryOrderId: row.delivery_order_id,
    purchaseOrderItemId: row.purchase_order_item_id,
    salesOrderItemId: row.sales_order_item_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    unitSnapshot: row.unit_snapshot,
    quantity: toDecimal(row.quantity, "quantity").toFixed(4),
    unitPriceSnapshot:
      showPricing && row.unit_price_snapshot !== undefined
        ? roundMoney(row.unit_price_snapshot, "unitPriceSnapshot").toFixed(2)
        : null,
    notes: row.notes,
  };
}

async function fetchPoItemsAndDeliveriesForAvailability(
  supabase: SupabaseClient,
  companyId: string,
  purchaseOrderId: string,
  excludeDeliveryOrderId?: string,
) {
  const [poItemsRes, existingDosRes] = await Promise.all([
    supabase
      .from("purchase_order_items")
      .select(
        "id, line_no, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, item_type_snapshot, quantity, unit_price",
      )
      .eq("company_id", companyId)
      .eq("purchase_order_id", purchaseOrderId)
      .order("line_no", { ascending: true })
      .returns<
        {
          id: string;
          line_no: number;
          product_id: string | null;
          sku_snapshot: string;
          product_name_snapshot: string;
          unit_snapshot: string;
          item_type_snapshot: ProductItemType;
          quantity: string | number;
          unit_price: string | number;
        }[]
      >(),
    supabase
      .from("delivery_orders")
      .select("id, status")
      .eq("company_id", companyId)
      .eq("purchase_order_id", purchaseOrderId)
      .neq("status", "cancelled")
      .returns<{ id: string; status: DeliveryStatus }[]>(),
  ]);

  const poItems = poItemsRes.data ?? [];
  const activeDos = existingDosRes.data ?? [];
  const statusByDoId = new Map(activeDos.map((d) => [d.id, d.status]));

  let deliveryItemRows: ExistingDeliveryAllocationRow[] = [];
  if (activeDos.length > 0) {
    const { data: doiRows } = await supabase
      .from("delivery_order_items")
      .select("delivery_order_id, purchase_order_item_id, quantity")
      .eq("company_id", companyId)
      .in(
        "delivery_order_id",
        activeDos.map((d) => d.id),
      )
      .returns<
        {
          delivery_order_id: string;
          purchase_order_item_id: string;
          quantity: string | number;
        }[]
      >();

    deliveryItemRows = (doiRows ?? []).map((r) => ({
      deliveryOrderId: r.delivery_order_id,
      status: statusByDoId.get(r.delivery_order_id) ?? "draft",
      purchaseOrderItemId: r.purchase_order_item_id,
      quantity: r.quantity,
    }));
  }

  const basePoItems: PoItemBaseForDelivery[] = poItems.map((p) => ({
    purchaseOrderItemId: p.id,
    lineNo: p.line_no,
    productId: p.product_id,
    skuSnapshot: p.sku_snapshot,
    productNameSnapshot: p.product_name_snapshot,
    unitSnapshot: p.unit_snapshot,
    itemTypeSnapshot: p.item_type_snapshot,
    orderedQty: p.quantity,
  }));

  const unitPriceMap = new Map(
    poItems.map((p) => [
      p.id,
      roundMoney(p.unit_price, "unitPriceSnapshot").toFixed(2),
    ]),
  );

  const summary = computePoDeliveryAvailability(
    basePoItems,
    deliveryItemRows,
    excludeDeliveryOrderId,
  );

  return { summary, unitPriceMap };
}

export async function getPoDeliveryAvailability(
  supabase: SupabaseClient,
  session: UserSessionContext,
  purchaseOrderId: string,
) {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const { summary } = await fetchPoItemsAndDeliveriesForAvailability(
    supabase,
    session.company.id,
    purchaseOrderId,
  );
  return summary;
}

export interface ListDeliveryOrdersOptions {
  purchaseOrderId?: string;
  salesOrderId?: string;
  status?: DeliveryStatus;
  search?: string;
}

export async function listDeliveryOrders(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListDeliveryOrdersOptions = {},
): Promise<DeliveryOrderRecord[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);

  let query = supabase
    .from("delivery_orders")
    .select("*")
    .eq("company_id", session.company.id)
    .order("delivery_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.salesOrderId) {
    query = query.eq("sales_order_id", options.salesOrderId);
  }
  if (options.status) {
    query = query.eq("status", options.status);
  }

  const { data: rows, error } = await query.returns<RawDoRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load Surat Jalan records: ${error.message}`,
      "DELIVERY_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const poIds = Array.from(new Set(list.map((d) => d.purchase_order_id)));
  const soIds = Array.from(
    new Set(list.map((d) => d.sales_order_id).filter(Boolean) as string[]),
  );
  const customerIds = Array.from(new Set(list.map((d) => d.customer_id)));

  const [posRes, sosRes, customersRes, contactsRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number, external_po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<
        { id: string; po_number: string; external_po_number: string | null }[]
      >(),
    soIds.length > 0
      ? supabase
          .from("sales_orders")
          .select("id, so_number")
          .eq("company_id", session.company.id)
          .in("id", soIds)
          .returns<{ id: string; so_number: string }[]>()
      : Promise.resolve({ data: [] as { id: string; so_number: string }[] }),
    supabase
      .from("customers")
      .select("id, company_name, customer_code")
      .eq("company_id", session.company.id)
      .in("id", customerIds)
      .returns<{ id: string; company_name: string; customer_code: string }[]>(),
    supabase
      .from("customer_contacts")
      .select("id, name")
      .eq("company_id", session.company.id)
      .in("customer_id", customerIds)
      .returns<{ id: string; name: string }[]>(),
  ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p]));
  const soMap = new Map((sosRes.data ?? []).map((s) => [s.id, s.so_number]));
  const customerMap = new Map(
    (customersRes.data ?? []).map((c) => [c.id, c]),
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c.name]),
  );

  let mapped = list.map((row) =>
    mapDoRow(row, poMap, soMap, customerMap, contactMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (d) =>
        d.sjNumber.toLowerCase().includes(search) ||
        d.poNumber.toLowerCase().includes(search) ||
        (d.externalPoNumber ?? "").toLowerCase().includes(search) ||
        (d.soNumber ?? "").toLowerCase().includes(search) ||
        d.customerName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getDeliveryOrderDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  deliveryOrderId: string,
): Promise<DeliveryOrderDetailData> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  const { data: row, error } = await supabase
    .from("delivery_orders")
    .select("*")
    .eq("id", deliveryOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawDoRow>();

  if (error || !row) {
    throw new NotFoundError("Surat Jalan not found.");
  }

  const [itemsRes, poRes, soRes, customerRes, contactRes, poFulfillment] =
    await Promise.all([
      supabase
        .from("delivery_order_items")
        .select(showPricing ? DOI_ALL_COLS : DOI_NON_FINANCIAL_COLS)
        .eq("delivery_order_id", row.id)
        .eq("company_id", session.company.id)
        .order("line_no", { ascending: true })
        .returns<RawDoItemRow[]>(),
      supabase
        .from("purchase_orders")
        .select("id, po_number, external_po_number")
        .eq("id", row.purchase_order_id)
        .eq("company_id", session.company.id)
        .maybeSingle<{
          id: string;
          po_number: string;
          external_po_number: string | null;
        }>(),
      row.sales_order_id
        ? supabase
            .from("sales_orders")
            .select("id, so_number")
            .eq("id", row.sales_order_id)
            .eq("company_id", session.company.id)
            .maybeSingle<{ id: string; so_number: string }>()
        : Promise.resolve({ data: null }),
      supabase
        .from("customers")
        .select("id, company_name, customer_code")
        .eq("id", row.customer_id)
        .eq("company_id", session.company.id)
        .maybeSingle<{
          id: string;
          company_name: string;
          customer_code: string;
        }>(),
      row.customer_contact_id
        ? supabase
            .from("customer_contacts")
            .select("id, name")
            .eq("id", row.customer_contact_id)
            .eq("company_id", session.company.id)
            .maybeSingle<{ id: string; name: string }>()
        : Promise.resolve({ data: null }),
      fetchPoItemsAndDeliveriesForAvailability(
        supabase,
        session.company.id,
        row.purchase_order_id,
      ),
    ]);

  const poMap = new Map(poRes.data ? [[poRes.data.id, poRes.data]] : []);
  const soMap = new Map(
    soRes.data ? [[soRes.data.id, soRes.data.so_number]] : [],
  );
  const customerMap = new Map(
    customerRes.data ? [[customerRes.data.id, customerRes.data]] : [],
  );
  const contactMap = new Map(
    contactRes.data ? [[contactRes.data.id, contactRes.data.name]] : [],
  );

  return {
    deliveryOrder: mapDoRow(row, poMap, soMap, customerMap, contactMap),
    items: (itemsRes.data ?? []).map((item) => mapDoItemRow(item, showPricing)),
    poFulfillmentSummary: poFulfillment.summary,
  };
}

async function syncParentPoAndSoStatusAfterDelivery(
  supabase: SupabaseClient,
  session: UserSessionContext,
  po: { id: string; po_number: string; status: PoStatus },
  salesOrderId: string | null,
  triggerDeliveryNumber: string,
): Promise<void> {
  const { summary } = await fetchPoItemsAndDeliveriesForAvailability(
    supabase,
    session.company.id,
    po.id,
  );

  if (po.status !== "completed" && po.status !== "cancelled") {
    let nextPoStatus: PoStatus | null = null;
    if (summary.deliveryStatus === "partial" && po.status !== "partial") {
      nextPoStatus = "partial";
    } else if (
      summary.deliveryStatus === "pending" &&
      po.status === "partial"
    ) {
      nextPoStatus = "processing";
    }

    if (nextPoStatus) {
      await supabase
        .from("purchase_orders")
        .update({ status: nextPoStatus, updated_by: session.user.id })
        .eq("id", po.id)
        .eq("company_id", session.company.id);

      await recordAuditLog(supabase, session, {
        entityType: "purchase_order",
        entityId: po.id,
        entityNumber: po.po_number,
        purchaseOrderId: po.id,
        action: `po.status_${nextPoStatus}`,
        oldValues: { status: po.status },
        newValues: { status: nextPoStatus },
        reason: `Delivery status updated via ${triggerDeliveryNumber} (${summary.deliveryStatus})`,
      });
    }
  }

  if (salesOrderId && summary.deliveryStatus !== "pending") {
    const { data: so } = await supabase
      .from("sales_orders")
      .select("id, so_number, status")
      .eq("id", salesOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; so_number: string; status: SalesOrderStatus }>();

    if (so && so.status === "confirmed") {
      await supabase
        .from("sales_orders")
        .update({ status: "processing", updated_by: session.user.id })
        .eq("id", so.id)
        .eq("company_id", session.company.id);

      await recordAuditLog(supabase, session, {
        entityType: "sales_order",
        entityId: so.id,
        entityNumber: so.so_number,
        purchaseOrderId: po.id,
        action: "so.status_processing",
        oldValues: { status: "confirmed" },
        newValues: { status: "processing" },
        reason: `Dispatched via ${triggerDeliveryNumber}`,
      });
    }
  }
}

/**
 * Creates a Surat Jalan from PO/SO, auto-filling customer, address, and PO snapshot prices,
 * while strictly blocking shipments exceeding remaining PO quantity unless overridden by Admin.
 */
export async function createDeliveryOrder(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<DeliveryOrderRecord> {
  assertPermission(session, "delivery.manage");
  const parsed = deliveryOrderCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Surat Jalan input.",
    );
  }
  const input = parsed.data;

  const { data: po, error: poErr } = await supabase
    .from("purchase_orders")
    .select(
      "id, po_number, external_po_number, customer_id, customer_contact_id, shipping_address, status",
    )
    .eq("id", input.purchaseOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      po_number: string;
      external_po_number: string | null;
      customer_id: string;
      customer_contact_id: string | null;
      shipping_address: string;
      status: PoStatus;
    }>();

  if (poErr || !po) {
    throw new NotFoundError("Customer PO not found.");
  }

  if (
    po.status !== "verified" &&
    po.status !== "processing" &&
    po.status !== "partial"
  ) {
    throw new DocumentStateError(
      `Cannot create Surat Jalan for Customer PO ${po.po_number} with status '${po.status}'.`,
    );
  }

  let linkedSoNumber: string | null = null;
  const soItemByPoItem = new Map<string, string>();
  if (input.salesOrderId) {
    const { data: so } = await supabase
      .from("sales_orders")
      .select("id, so_number, purchase_order_id, status")
      .eq("id", input.salesOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        so_number: string;
        purchase_order_id: string;
        status: SalesOrderStatus;
      }>();

    if (!so || so.purchase_order_id !== po.id) {
      throw new ValidationError(
        "Selected Sales Order does not belong to this Customer PO.",
      );
    }
    if (so.status === "draft" || so.status === "cancelled") {
      throw new DocumentStateError(
        `Sales Order ${so.so_number} must be confirmed before creating Surat Jalan.`,
      );
    }
    linkedSoNumber = so.so_number;

    const { data: soItems } = await supabase
      .from("sales_order_items")
      .select("id, purchase_order_item_id")
      .eq("company_id", session.company.id)
      .eq("sales_order_id", so.id)
      .returns<{ id: string; purchase_order_item_id: string }[]>();

    for (const si of soItems ?? []) {
      soItemByPoItem.set(si.purchase_order_item_id, si.id);
    }
  }

  const [{ summary, unitPriceMap }, settingsRes] = await Promise.all([
    fetchPoItemsAndDeliveriesForAvailability(
      supabase,
      session.company.id,
      po.id,
    ),
    supabase
      .from("settings")
      .select("allow_over_delivery_with_override")
      .eq("company_id", session.company.id)
      .maybeSingle<{ allow_over_delivery_with_override: boolean }>(),
  ]);

  const allowOverridePolicy =
    settingsRes.data?.allow_over_delivery_with_override ?? true;

  if (input.isOverride) {
    assertPermission(session, "delivery.override_qty");
  }

  const { exceededRemaining } = validateDeliveryQuantities(
    input.items,
    summary.items,
    {
      isOverride: input.isOverride,
      overrideReason: input.overrideReason,
      allowOverridePolicy,
    },
  );

  const effectiveOverride = input.isOverride && exceededRemaining;

  const availabilityMap = new Map(
    summary.items.map((i) => [i.purchaseOrderItemId, i]),
  );

  const sjNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "SJ",
    input.deliveryDate,
  );

  const nowIso = new Date().toISOString();
  const { data: createdHeader, error: headerErr } = await supabase
    .from("delivery_orders")
    .insert({
      company_id: session.company.id,
      sj_number: sjNumber,
      purchase_order_id: po.id,
      sales_order_id: input.salesOrderId,
      customer_id: po.customer_id,
      customer_contact_id: po.customer_contact_id,
      delivery_date: input.deliveryDate,
      shipping_address: input.shippingAddress ?? po.shipping_address,
      driver_name: input.driverName,
      vehicle_number: input.vehicleNumber,
      expedition_name: input.expeditionName,
      tracking_number: input.trackingNumber,
      status: "draft",
      is_override: effectiveOverride,
      override_reason: effectiveOverride ? input.overrideReason : null,
      override_approved_by: effectiveOverride ? session.user.id : null,
      override_approved_at: effectiveOverride ? nowIso : null,
      dispatched_at: null,
      delivered_at: null,
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawDoRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create Surat Jalan: ${headerErr?.message ?? "unknown"}`,
      "DELIVERY_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase
    .from("delivery_order_items")
    .insert(
      input.items.map((line, idx) => {
        const avail = availabilityMap.get(line.purchaseOrderItemId)!;
        const unitPrice = unitPriceMap.get(line.purchaseOrderItemId) ?? "0.00";
        return {
          company_id: session.company.id,
          delivery_order_id: createdHeader.id,
          purchase_order_item_id: line.purchaseOrderItemId,
          sales_order_item_id:
            line.salesOrderItemId ??
            soItemByPoItem.get(line.purchaseOrderItemId) ??
            null,
          line_no: idx + 1,
          product_id: avail.productId,
          sku_snapshot: avail.skuSnapshot,
          product_name_snapshot: avail.productNameSnapshot,
          unit_snapshot: avail.unitSnapshot,
          quantity: roundQty(line.quantity, "delivery_quantity").toFixed(4),
          unit_price_snapshot: unitPrice,
          notes: line.notes,
        };
      }),
    );

  if (itemsErr) {
    throw new DomainError(
      `Surat Jalan saved, but failed to insert items: ${itemsErr.message}`,
      "DELIVERY_ITEMS_CREATE_FAILED",
      500,
    );
  }

  let finalHeader = createdHeader;
  if (input.initialStatus !== "draft") {
    const { data: finalized, error: finErr } = await supabase
      .from("delivery_orders")
      .update({
        status: input.initialStatus,
        dispatched_at:
          input.initialStatus === "prepared" ||
          input.initialStatus === "delivered"
            ? nowIso
            : null,
        delivered_at: input.initialStatus === "delivered" ? nowIso : null,
        updated_by: session.user.id,
      })
      .eq("id", createdHeader.id)
      .eq("company_id", session.company.id)
      .select("*")
      .single<RawDoRow>();

    if (finErr || !finalized) {
      throw new DomainError(
        `Surat Jalan items saved, but failed to finalize status: ${finErr?.message ?? "unknown"}`,
        "DELIVERY_FINALIZE_FAILED",
        500,
      );
    }
    finalHeader = finalized;
  }

  await recordAuditLog(supabase, session, {
    entityType: "delivery_order",
    entityId: finalHeader.id,
    entityNumber: finalHeader.sj_number,
    purchaseOrderId: po.id,
    action: effectiveOverride ? "delivery.created_with_override" : "delivery.created",
    newValues: {
      sjNumber: finalHeader.sj_number,
      status: finalHeader.status,
      isOverride: effectiveOverride,
      itemCount: input.items.length,
    },
    reason: effectiveOverride ? input.overrideReason : null,
  });

  if (DELIVERED_STATUSES.has(finalHeader.status)) {
    await syncParentPoAndSoStatusAfterDelivery(
      supabase,
      session,
      po,
      input.salesOrderId,
      finalHeader.sj_number,
    );
  }

  return mapDoRow(
    finalHeader,
    new Map([[po.id, { po_number: po.po_number, external_po_number: po.external_po_number }]]),
    linkedSoNumber && input.salesOrderId
      ? new Map([[input.salesOrderId, linkedSoNumber]])
      : new Map(),
    new Map(),
    new Map(),
  );
}

export async function transitionDeliveryStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<DeliveryOrderRecord> {
  const parsed = deliveryStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Surat Jalan status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("delivery_orders")
    .select("*")
    .eq("id", input.deliveryOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawDoRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Surat Jalan not found.");
  }

  assertDeliveryTransition(existing.status, input.nextStatus);

  if (
    input.nextStatus === "cancelled" &&
    DELIVERED_STATUSES.has(existing.status)
  ) {
    assertPermission(session, "document.cancel_final");
  } else {
    assertPermission(session, "delivery.manage");
  }

  const { data: po } = await supabase
    .from("purchase_orders")
    .select("id, po_number, external_po_number, status")
    .eq("id", existing.purchase_order_id)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      po_number: string;
      external_po_number: string | null;
      status: PoStatus;
    }>();

  if (!po) {
    throw new NotFoundError("Parent Customer PO not found.");
  }

  // Re-validate quantities atomically before moving out of draft
  if (
    existing.status === "draft" &&
    (input.nextStatus === "prepared" || input.nextStatus === "delivered")
  ) {
    const [{ data: existingItems }, { summary }, settingsRes] =
      await Promise.all([
        supabase
          .from("delivery_order_items")
          .select("purchase_order_item_id, quantity")
          .eq("delivery_order_id", existing.id)
          .eq("company_id", session.company.id)
          .returns<
            { purchase_order_item_id: string; quantity: string | number }[]
          >(),
        fetchPoItemsAndDeliveriesForAvailability(
          supabase,
          session.company.id,
          po.id,
          existing.id,
        ),
        supabase
          .from("settings")
          .select("allow_over_delivery_with_override")
          .eq("company_id", session.company.id)
          .maybeSingle<{ allow_over_delivery_with_override: boolean }>(),
      ]);

    validateDeliveryQuantities(
      (existingItems ?? []).map((i) => ({
        purchaseOrderItemId: i.purchase_order_item_id,
        quantity: Number(i.quantity),
      })),
      summary.items,
      {
        isOverride: existing.is_override,
        overrideReason: existing.override_reason,
        allowOverridePolicy:
          settingsRes.data?.allow_over_delivery_with_override ?? true,
      },
    );
  }

  if (input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }

    const [bastRes, drRes, invRes] = await Promise.all([
      supabase
        .from("bast")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("delivery_order_id", existing.id)
        .neq("status", "cancelled"),
      supabase
        .from("delivery_receipts")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("delivery_order_id", existing.id)
        .neq("status", "cancelled"),
      supabase
        .from("invoices")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("delivery_order_id", existing.id)
        .neq("status", "cancelled"),
    ]);

    if (
      (bastRes.count ?? 0) > 0 ||
      (drRes.count ?? 0) > 0 ||
      (invRes.count ?? 0) > 0
    ) {
      throw new DocumentStateError(
        "Cannot cancel Surat Jalan while active BAST, Delivery Receipts, or Invoices reference it.",
      );
    }
  }

  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };

  if (input.nextStatus === "prepared") {
    updatePayload.dispatched_at = existing.dispatched_at ?? nowIso;
  } else if (input.nextStatus === "delivered") {
    updatePayload.dispatched_at = existing.dispatched_at ?? nowIso;
    updatePayload.delivered_at = existing.delivered_at ?? nowIso;
  } else if (input.nextStatus === "cancelled") {
    updatePayload.cancelled_at = nowIso;
    updatePayload.cancelled_by = session.user.id;
    updatePayload.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("delivery_orders")
    .update(updatePayload)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawDoRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Surat Jalan status: ${updErr?.message ?? "unknown"}`,
      "DELIVERY_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "delivery_order",
    entityId: updated.id,
    entityNumber: updated.sj_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `delivery.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  if (
    DELIVERED_STATUSES.has(updated.status) ||
    input.nextStatus === "cancelled"
  ) {
    await syncParentPoAndSoStatusAfterDelivery(
      supabase,
      session,
      po,
      updated.sales_order_id,
      updated.sj_number,
    );
  }

  return mapDoRow(updated, new Map([[po.id, po]]), new Map(), new Map(), new Map());
}

import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import {
  assertPermission,
  assertRole,
  canViewPricing,
} from "@/lib/auth/permissions";
import {
  calculateDocumentTotals,
  roundMoney,
  roundQty,
  toDecimal,
} from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  QuantityExceededError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  salesOrderCreateSchema,
  salesOrderStatusTransitionSchema,
} from "@/lib/validators/sales-order";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import { listPurchaseRequests } from "@/services/purchase-request.service";
import type {
  DiscountType,
  PoStatus,
  ProductItemType,
  SalesOrderDetailData,
  SalesOrderLineItemRecord,
  SalesOrderRecord,
  SalesOrderStatus,
  TaxCalculationMode,
  UserSessionContext,
} from "@/types/domain";

const SO_ALLOWED_TRANSITIONS: Record<
  SalesOrderStatus,
  readonly SalesOrderStatus[]
> = {
  draft: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function assertSalesOrderTransition(
  currentStatus: SalesOrderStatus,
  nextStatus: SalesOrderStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Sales Order is already in '${currentStatus}' status.`,
    );
  }
  const allowed = SO_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Sales Order from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

const SO_NON_FINANCIAL_COLS =
  "id, company_id, so_number, purchase_order_id, customer_id, customer_contact_id, sales_person_id, so_date, expected_delivery_date, shipping_address, payment_terms_label, payment_terms_days, currency, status, confirmed_at, confirmed_by, notes, cancelled_at, cancellation_reason, created_at, updated_at";

const SO_ALL_COLS = `${SO_NON_FINANCIAL_COLS}, subtotal, discount_total, tax_base, tax_total, grand_total`;

const SO_ITEM_NON_FINANCIAL_COLS =
  "id, company_id, sales_order_id, purchase_order_item_id, line_no, product_id, sku_snapshot, product_name_snapshot, description_snapshot, unit_snapshot, item_type_snapshot, quantity, notes";

const SO_ITEM_ALL_COLS = `${SO_ITEM_NON_FINANCIAL_COLS}, unit_price, cost_price_snapshot, discount_amount, tax_rate_percent, tax_amount, line_subtotal, line_total`;

interface RawSoRow {
  id: string;
  company_id: string;
  so_number: string;
  purchase_order_id: string;
  customer_id: string;
  customer_contact_id: string | null;
  sales_person_id: string | null;
  so_date: string;
  expected_delivery_date: string | null;
  shipping_address: string;
  payment_terms_label: string;
  payment_terms_days: number;
  currency: string;
  subtotal?: string | number;
  discount_total?: string | number;
  tax_base?: string | number;
  tax_total?: string | number;
  grand_total?: string | number;
  status: SalesOrderStatus;
  confirmed_at: string | null;
  confirmed_by: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface RawSoItemRow {
  id: string;
  company_id: string;
  sales_order_id: string;
  purchase_order_item_id: string;
  line_no: number;
  product_id: string | null;
  sku_snapshot: string;
  product_name_snapshot: string;
  description_snapshot: string | null;
  unit_snapshot: string;
  item_type_snapshot: ProductItemType;
  quantity: string | number;
  unit_price?: string | number;
  cost_price_snapshot?: string | number;
  discount_amount?: string | number;
  tax_rate_percent?: string | number;
  tax_amount?: string | number;
  line_subtotal?: string | number;
  line_total?: string | number;
  notes: string | null;
}

function mapSoRow(
  row: RawSoRow,
  showPricing: boolean,
  poMap: Map<string, { po_number: string; external_po_number: string | null }>,
  customerMap: Map<string, { company_name: string; customer_code: string }>,
  contactMap: Map<string, string>,
  userMap: Map<string, string>,
): SalesOrderRecord {
  const po = poMap.get(row.purchase_order_id);
  const cust = customerMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    soNumber: row.so_number,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Unknown Customer",
    customerCode: cust?.customer_code ?? "",
    customerContactId: row.customer_contact_id,
    customerContactName: row.customer_contact_id
      ? (contactMap.get(row.customer_contact_id) ?? null)
      : null,
    salesPersonId: row.sales_person_id,
    salesPersonName: row.sales_person_id
      ? (userMap.get(row.sales_person_id) ?? null)
      : null,
    soDate: row.so_date,
    expectedDeliveryDate: row.expected_delivery_date,
    shippingAddress: row.shipping_address,
    paymentTermsLabel: row.payment_terms_label,
    paymentTermsDays: row.payment_terms_days,
    currency: row.currency,
    subtotal:
      showPricing && row.subtotal !== undefined
        ? roundMoney(row.subtotal, "subtotal").toFixed(2)
        : null,
    discountTotal:
      showPricing && row.discount_total !== undefined
        ? roundMoney(row.discount_total, "discountTotal").toFixed(2)
        : null,
    taxBase:
      showPricing && row.tax_base !== undefined
        ? roundMoney(row.tax_base, "taxBase").toFixed(2)
        : null,
    taxTotal:
      showPricing && row.tax_total !== undefined
        ? roundMoney(row.tax_total, "taxTotal").toFixed(2)
        : null,
    grandTotal:
      showPricing && row.grand_total !== undefined
        ? roundMoney(row.grand_total, "grandTotal").toFixed(2)
        : null,
    status: row.status,
    confirmedAt: row.confirmed_at,
    confirmedBy: row.confirmed_by,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSoItemRow(
  row: RawSoItemRow,
  showPricing: boolean,
): SalesOrderLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    salesOrderId: row.sales_order_id,
    purchaseOrderItemId: row.purchase_order_item_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    descriptionSnapshot: row.description_snapshot,
    unitSnapshot: row.unit_snapshot,
    itemTypeSnapshot: row.item_type_snapshot,
    quantity: toDecimal(row.quantity, "quantity").toFixed(4),
    unitPrice:
      showPricing && row.unit_price !== undefined
        ? roundMoney(row.unit_price, "unitPrice").toFixed(2)
        : null,
    costPriceSnapshot:
      showPricing && row.cost_price_snapshot !== undefined
        ? roundMoney(row.cost_price_snapshot, "costPriceSnapshot").toFixed(2)
        : null,
    discountAmount:
      showPricing && row.discount_amount !== undefined
        ? roundMoney(row.discount_amount, "discountAmount").toFixed(2)
        : null,
    taxRatePercent:
      showPricing && row.tax_rate_percent !== undefined
        ? toDecimal(row.tax_rate_percent, "taxRatePercent").toFixed(4)
        : null,
    taxAmount:
      showPricing && row.tax_amount !== undefined
        ? roundMoney(row.tax_amount, "taxAmount").toFixed(2)
        : null,
    lineSubtotal:
      showPricing && row.line_subtotal !== undefined
        ? roundMoney(row.line_subtotal, "lineSubtotal").toFixed(2)
        : null,
    lineTotal:
      showPricing && row.line_total !== undefined
        ? roundMoney(row.line_total, "lineTotal").toFixed(2)
        : null,
    notes: row.notes,
  };
}

export interface ListSalesOrdersOptions {
  status?: SalesOrderStatus;
  purchaseOrderId?: string;
  search?: string;
}

export async function listSalesOrders(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListSalesOrdersOptions = {},
): Promise<SalesOrderRecord[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  let query = supabase
    .from("sales_orders")
    .select(showPricing ? SO_ALL_COLS : SO_NON_FINANCIAL_COLS)
    .eq("company_id", session.company.id)
    .order("so_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.status) {
    query = query.eq("status", options.status);
  }
  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }

  const { data: rows, error } = await query.returns<RawSoRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load Sales Orders: ${error.message}`,
      "SO_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const poIds = Array.from(new Set(list.map((s) => s.purchase_order_id)));
  const customerIds = Array.from(new Set(list.map((s) => s.customer_id)));

  const [posRes, customersRes, contactsRes, usersRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number, external_po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<
        { id: string; po_number: string; external_po_number: string | null }[]
      >(),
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
    supabase
      .from("users")
      .select("id, full_name")
      .eq("company_id", session.company.id)
      .returns<{ id: string; full_name: string }[]>(),
  ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p]));
  const customerMap = new Map(
    (customersRes.data ?? []).map((c) => [c.id, c]),
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c.name]),
  );
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );

  let mapped = list.map((row) =>
    mapSoRow(row, showPricing, poMap, customerMap, contactMap, userMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (so) =>
        so.soNumber.toLowerCase().includes(search) ||
        so.poNumber.toLowerCase().includes(search) ||
        (so.externalPoNumber ?? "").toLowerCase().includes(search) ||
        so.customerName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getSalesOrderDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  soId: string,
): Promise<SalesOrderDetailData> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  const { data: row, error } = await supabase
    .from("sales_orders")
    .select(showPricing ? SO_ALL_COLS : SO_NON_FINANCIAL_COLS)
    .eq("id", soId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawSoRow>();

  if (error || !row) {
    throw new NotFoundError("Sales Order not found.");
  }

  const [itemsRes, poRes, customerRes, contactRes, usersRes, prs] =
    await Promise.all([
      supabase
        .from("sales_order_items")
        .select(showPricing ? SO_ITEM_ALL_COLS : SO_ITEM_NON_FINANCIAL_COLS)
        .eq("sales_order_id", row.id)
        .eq("company_id", session.company.id)
        .order("line_no", { ascending: true })
        .returns<RawSoItemRow[]>(),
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
      supabase
        .from("users")
        .select("id, full_name")
        .eq("company_id", session.company.id)
        .returns<{ id: string; full_name: string }[]>(),
      listPurchaseRequests(supabase, session, { salesOrderId: row.id }),
    ]);

  const poMap = new Map(poRes.data ? [[poRes.data.id, poRes.data]] : []);
  const customerMap = new Map(
    customerRes.data ? [[customerRes.data.id, customerRes.data]] : [],
  );
  const contactMap = new Map(
    contactRes.data ? [[contactRes.data.id, contactRes.data.name]] : [],
  );
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );

  return {
    salesOrder: mapSoRow(
      row,
      showPricing,
      poMap,
      customerMap,
      contactMap,
      userMap,
    ),
    items: (itemsRes.data ?? []).map((item) => mapSoItemRow(item, showPricing)),
    linkedPurchaseRequests: prs,
  };
}

/**
 * Creates a Sales Order from a verified/active Customer PO, inheriting snapshots and tracking remaining PO allocation.
 */
export async function createSalesOrderFromPo(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<SalesOrderRecord> {
  assertPermission(session, "so.manage");
  const parsed = salesOrderCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Sales Order input.",
    );
  }
  const input = parsed.data;

  const { data: po, error: poErr } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", input.purchaseOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      po_number: string;
      external_po_number: string | null;
      customer_id: string;
      customer_contact_id: string | null;
      sales_person_id: string | null;
      expected_delivery_date: string | null;
      shipping_address: string;
      payment_terms_label: string;
      payment_terms_days: number;
      currency: string;
      discount_type: DiscountType;
      discount_value: string | number;
      subtotal: string | number;
      discount_total: string | number;
      tax_base: string | number;
      tax_total: string | number;
      grand_total: string | number;
      status: PoStatus;
    }>();

  if (poErr || !po) {
    throw new NotFoundError("Customer PO not found.");
  }

  if (po.status === "received") {
    throw new DocumentStateError(
      `Customer PO ${po.po_number} must be verified before creating a Sales Order.`,
    );
  }
  if (po.status === "cancelled" || po.status === "completed") {
    throw new DocumentStateError(
      `Cannot create Sales Order for a '${po.status}' Customer PO.`,
    );
  }

  const [poItemsRes, existingSoRes, settingsRes] = await Promise.all([
    supabase
      .from("purchase_order_items")
      .select("*")
      .eq("purchase_order_id", po.id)
      .eq("company_id", session.company.id)
      .order("line_no", { ascending: true })
      .returns<
        {
          id: string;
          line_no: number;
          product_id: string | null;
          sku_snapshot: string;
          product_name_snapshot: string;
          description_snapshot: string | null;
          unit_snapshot: string;
          item_type_snapshot: ProductItemType;
          quantity: string | number;
          unit_price: string | number;
          cost_price_snapshot: string | number;
          discount_type: DiscountType;
          discount_value: string | number;
          discount_amount: string | number;
          tax_rate_id: string | null;
          tax_rate_percent: string | number;
          tax_amount: string | number;
          line_subtotal: string | number;
          line_total: string | number;
          notes: string | null;
        }[]
      >(),
    supabase
      .from("sales_orders")
      .select("id")
      .eq("company_id", session.company.id)
      .eq("purchase_order_id", po.id)
      .neq("status", "cancelled")
      .returns<{ id: string }[]>(),
    supabase
      .from("settings")
      .select("tax_calculation_mode")
      .eq("company_id", session.company.id)
      .maybeSingle<{ tax_calculation_mode: TaxCalculationMode }>(),
  ]);

  const poItems = poItemsRes.data ?? [];
  if (poItems.length === 0) {
    throw new ValidationError("Customer PO has no items.");
  }

  const activeSoIds = (existingSoRes.data ?? []).map((s) => s.id);
  const allocatedByPoItem = new Map<string, Decimal>();

  if (activeSoIds.length > 0) {
    const { data: existingSoItems } = await supabase
      .from("sales_order_items")
      .select("purchase_order_item_id, quantity")
      .eq("company_id", session.company.id)
      .in("sales_order_id", activeSoIds)
      .returns<{ purchase_order_item_id: string; quantity: string | number }[]>();

    for (const row of existingSoItems ?? []) {
      const prev =
        allocatedByPoItem.get(row.purchase_order_item_id) ?? new Decimal(0);
      allocatedByPoItem.set(
        row.purchase_order_item_id,
        prev.add(toDecimal(row.quantity, "so_quantity")),
      );
    }
  }

  const poItemMap = new Map(poItems.map((i) => [i.id, i]));
  const requestedLines =
    input.items && input.items.length > 0
      ? input.items
      : poItems
          .map((poi) => {
            const allocated =
              allocatedByPoItem.get(poi.id) ?? new Decimal(0);
            const rem = toDecimal(poi.quantity, "po_qty").sub(allocated);
            return rem.gt(0)
              ? {
                  purchaseOrderItemId: poi.id,
                  quantity: rem.toNumber(),
                  notes: poi.notes,
                }
              : null;
          })
          .filter(Boolean) as {
          purchaseOrderItemId: string;
          quantity: number;
          notes: string | null;
        }[];

  if (requestedLines.length === 0) {
    throw new QuantityExceededError(
      "All items on this Customer PO are already allocated to active Sales Orders.",
    );
  }

  const seenPoItems = new Set<string>();
  const resolvedInputs = requestedLines.map((req) => {
    if (seenPoItems.has(req.purchaseOrderItemId)) {
      throw new ValidationError("Duplicate PO item line in Sales Order.");
    }
    seenPoItems.add(req.purchaseOrderItemId);

    const poi = poItemMap.get(req.purchaseOrderItemId);
    if (!poi) {
      throw new NotFoundError(
        `PO item ${req.purchaseOrderItemId} does not belong to PO ${po.po_number}.`,
      );
    }

    const ordered = toDecimal(poi.quantity, "ordered_qty");
    const allocated = allocatedByPoItem.get(poi.id) ?? new Decimal(0);
    const remaining = ordered.sub(allocated);
    const requestedQty = roundQty(req.quantity, "so_quantity");

    if (requestedQty.gt(remaining)) {
      throw new QuantityExceededError(
        `Sales Order quantity (${requestedQty.toFixed(2)}) exceeds remaining unallocated PO quantity (${remaining.toFixed(2)}) for SKU ${poi.sku_snapshot}.`,
      );
    }

    const effectiveDiscountValue =
      poi.discount_type === "fixed_amount"
        ? roundMoney(
            toDecimal(poi.discount_value, "discount_value")
              .mul(requestedQty)
              .div(ordered),
          ).toNumber()
        : toDecimal(poi.discount_value, "discount_value").toNumber();

    return {
      poi,
      requestedQty,
      notes: req.notes ?? poi.notes,
      calcInput: {
        quantity: requestedQty.toFixed(4),
        unitPrice: poi.unit_price,
        discountType: poi.discount_type,
        discountValue: effectiveDiscountValue,
        taxRatePercent: poi.tax_rate_percent,
      },
    };
  });

  const taxMode: TaxCalculationMode =
    settingsRes.data?.tax_calculation_mode ?? "line_sum";
  const isFullUnmodifiedPo =
    activeSoIds.length === 0 &&
    resolvedInputs.length === poItems.length &&
    resolvedInputs.every((entry) =>
      entry.requestedQty.eq(toDecimal(entry.poi.quantity, "ordered_qty")),
    );

  const computedTotals = calculateDocumentTotals(
    resolvedInputs.map((r) => r.calcInput),
    {
      headerDiscountType: isFullUnmodifiedPo ? po.discount_type : "none",
      headerDiscountValue: isFullUnmodifiedPo ? po.discount_value : 0,
      taxCalculationMode: taxMode,
    },
  );

  const headerSubtotal = isFullUnmodifiedPo
    ? roundMoney(po.subtotal, "subtotal").toFixed(2)
    : computedTotals.subtotal;
  const headerDiscountTotal = isFullUnmodifiedPo
    ? roundMoney(po.discount_total, "discountTotal").toFixed(2)
    : computedTotals.discountTotal;
  const headerTaxBase = isFullUnmodifiedPo
    ? roundMoney(po.tax_base, "taxBase").toFixed(2)
    : computedTotals.taxBase;
  const headerTaxTotal = isFullUnmodifiedPo
    ? roundMoney(po.tax_total, "taxTotal").toFixed(2)
    : computedTotals.taxTotal;
  const headerGrandTotal = isFullUnmodifiedPo
    ? roundMoney(po.grand_total, "grandTotal").toFixed(2)
    : computedTotals.grandTotal;

  const soNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "SO",
    input.soDate,
  );

  const { data: createdHeader, error: headerErr } = await supabase
    .from("sales_orders")
    .insert({
      company_id: session.company.id,
      so_number: soNumber,
      purchase_order_id: po.id,
      customer_id: po.customer_id,
      customer_contact_id: po.customer_contact_id,
      sales_person_id: po.sales_person_id ?? session.user.id,
      so_date: input.soDate,
      expected_delivery_date:
        input.expectedDeliveryDate ?? po.expected_delivery_date,
      shipping_address: input.shippingAddress ?? po.shipping_address,
      payment_terms_label: po.payment_terms_label,
      payment_terms_days: po.payment_terms_days,
      currency: po.currency,
      subtotal: headerSubtotal,
      discount_total: headerDiscountTotal,
      tax_base: headerTaxBase,
      tax_total: headerTaxTotal,
      grand_total: headerGrandTotal,
      status: "draft",
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawSoRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create Sales Order: ${headerErr?.message ?? "unknown"}`,
      "SO_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase.from("sales_order_items").insert(
    resolvedInputs.map((entry, idx) => {
      const lineCalc = computedTotals.lines[idx]!;
      return {
        company_id: session.company.id,
        sales_order_id: createdHeader.id,
        purchase_order_item_id: entry.poi.id,
        line_no: idx + 1,
        product_id: entry.poi.product_id,
        sku_snapshot: entry.poi.sku_snapshot,
        product_name_snapshot: entry.poi.product_name_snapshot,
        description_snapshot: entry.poi.description_snapshot,
        unit_snapshot: entry.poi.unit_snapshot,
        item_type_snapshot: entry.poi.item_type_snapshot,
        quantity: lineCalc.quantity,
        unit_price: entry.poi.unit_price,
        cost_price_snapshot: entry.poi.cost_price_snapshot,
        discount_type: entry.poi.discount_type,
        discount_value: entry.poi.discount_value,
        discount_amount: lineCalc.discountAmount,
        tax_rate_id: entry.poi.tax_rate_id,
        tax_rate_percent: entry.poi.tax_rate_percent,
        tax_amount: lineCalc.taxAmount,
        line_subtotal: lineCalc.lineSubtotal,
        line_total: lineCalc.lineTotal,
        notes: entry.notes,
      };
    }),
  );

  if (itemsErr) {
    throw new DomainError(
      `Sales Order header saved, but failed to insert items: ${itemsErr.message}`,
      "SO_ITEMS_CREATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "sales_order",
    entityId: createdHeader.id,
    entityNumber: createdHeader.so_number,
    purchaseOrderId: po.id,
    action: "so.created",
    newValues: {
      soNumber: createdHeader.so_number,
      poNumber: po.po_number,
      itemCount: resolvedInputs.length,
    },
  });

  return mapSoRow(
    createdHeader,
    canViewPricing(session.user.role),
    new Map([[po.id, { po_number: po.po_number, external_po_number: po.external_po_number }]]),
    new Map(),
    new Map(),
    new Map(),
  );
}

/**
 * Transitions Sales Order status; confirming SO validates PO status and auto-advances PO `verified -> processing`.
 */
export async function transitionSalesOrderStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<SalesOrderRecord> {
  const parsed = salesOrderStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Sales Order status transition.",
    );
  }
  const input = parsed.data;
  const showPricing = canViewPricing(session.user.role);

  const { data: existing, error: findErr } = await supabase
    .from("sales_orders")
    .select(showPricing ? SO_ALL_COLS : SO_NON_FINANCIAL_COLS)
    .eq("id", input.salesOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawSoRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Sales Order not found.");
  }

  assertSalesOrderTransition(existing.status, input.nextStatus);

  if (input.nextStatus === "processing") {
    assertPermission(session, "so.view_and_process");
  } else if (input.nextStatus === "cancelled" && existing.status !== "draft") {
    assertPermission(session, "document.cancel_final");
  } else {
    assertPermission(session, "so.manage");
  }

  const { data: parentPo } = await supabase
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

  if (!parentPo) {
    throw new NotFoundError("Parent Customer PO not found.");
  }

  if (input.nextStatus === "confirmed") {
    if (parentPo.status === "received" || parentPo.status === "cancelled") {
      throw new DocumentStateError(
        `Cannot confirm Sales Order because Customer PO ${parentPo.po_number} is '${parentPo.status}'.`,
      );
    }
  }

  if (input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }

    const [doRes, bastRes] = await Promise.all([
      supabase
        .from("delivery_orders")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("sales_order_id", existing.id)
        .neq("status", "cancelled"),
      supabase
        .from("bast")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("sales_order_id", existing.id)
        .neq("status", "cancelled"),
    ]);

    if ((doRes.count ?? 0) > 0 || (bastRes.count ?? 0) > 0) {
      throw new DocumentStateError(
        "Cannot cancel Sales Order while active Surat Jalan or BAST documents exist.",
      );
    }
  }

  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };

  if (input.nextStatus === "confirmed") {
    updatePayload.confirmed_at = nowIso;
    updatePayload.confirmed_by = session.user.id;
  } else if (input.nextStatus === "cancelled") {
    updatePayload.cancelled_at = nowIso;
    updatePayload.cancelled_by = session.user.id;
    updatePayload.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("sales_orders")
    .update(updatePayload)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select(showPricing ? SO_ALL_COLS : SO_NON_FINANCIAL_COLS)
    .single<RawSoRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Sales Order status: ${updErr?.message ?? "unknown"}`,
      "SO_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "sales_order",
    entityId: updated.id,
    entityNumber: updated.so_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `so.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  // Auto-advance Customer PO from `verified` -> `processing` upon SO confirmation
  if (input.nextStatus === "confirmed" && parentPo.status === "verified") {
    const { error: poUpdErr } = await supabase
      .from("purchase_orders")
      .update({
        status: "processing",
        updated_by: session.user.id,
      })
      .eq("id", parentPo.id)
      .eq("company_id", session.company.id);

    if (poUpdErr) {
      throw new DomainError(
        `Sales Order confirmed, but failed to advance PO status to processing: ${poUpdErr.message}`,
        "PO_AUTO_ADVANCE_FAILED",
        500,
      );
    }

    await recordAuditLog(supabase, session, {
      entityType: "purchase_order",
      entityId: parentPo.id,
      entityNumber: parentPo.po_number,
      purchaseOrderId: parentPo.id,
      action: "po.status_processing",
      oldValues: { status: "verified" },
      newValues: { status: "processing" },
      reason: `Auto-advanced upon confirming Sales Order ${updated.so_number}`,
    });
  }

  return mapSoRow(
    updated,
    showPricing,
    new Map([[parentPo.id, parentPo]]),
    new Map(),
    new Map(),
    new Map(),
  );
}

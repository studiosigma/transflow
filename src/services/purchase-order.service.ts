import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertPermission,
  assertRole,
  assertRoleOrPermission,
} from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  ImmutableDocumentError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  convertQuotationToPoSchema,
  purchaseOrderCreateSchema,
  purchaseOrderStatusTransitionSchema,
  purchaseOrderUpdateSchema,
} from "@/lib/validators/purchase-order";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import {
  mapDocumentRow,
  uploadDocumentRecord,
} from "@/services/storage.service";
import { resolveTransactionItemsAndTotals } from "@/services/transaction-pricing.service";
import type {
  DiscountType,
  PoStatus,
  ProductItemType,
  PurchaseOrderDetailData,
  PurchaseOrderLineItemRecord,
  PurchaseOrderRecord,
  PurchaseRequestStatus,
  QuotationStatus,
  SalesOrderStatus,
  StoredDocumentMetadata,
  UserSessionContext,
} from "@/types/domain";

const PO_ALLOWED_TRANSITIONS: Record<PoStatus, readonly PoStatus[]> = {
  received: ["verified", "cancelled"],
  verified: ["processing", "cancelled"],
  processing: ["partial", "completed", "cancelled"],
  partial: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function assertPurchaseOrderTransition(
  currentStatus: PoStatus,
  nextStatus: PoStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Customer PO is already in '${currentStatus}' status.`,
    );
  }
  const allowed = PO_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Customer PO from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

interface RawPoRow {
  id: string;
  company_id: string;
  po_number: string;
  external_po_number: string | null;
  quotation_id: string | null;
  customer_id: string;
  customer_contact_id: string | null;
  sales_person_id: string | null;
  po_date: string;
  expected_delivery_date: string | null;
  shipping_address: string;
  billing_address: string | null;
  payment_terms_label: string;
  payment_terms_days: number;
  currency: string;
  subtotal: string | number;
  discount_type: DiscountType;
  discount_value: string | number;
  discount_total: string | number;
  tax_base: string | number;
  tax_total: string | number;
  grand_total: string | number;
  status: PoStatus;
  source_document_id: string | null;
  notes: string | null;
  verified_at: string | null;
  verified_by: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface RawPoItemRow {
  id: string;
  company_id: string;
  purchase_order_id: string;
  quotation_item_id: string | null;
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
}

function mapPoRow(
  row: RawPoRow,
  customerMap: Map<string, { company_name: string; customer_code: string }>,
  contactMap: Map<string, string>,
  userMap: Map<string, string>,
  quotationMap: Map<string, string>,
): PurchaseOrderRecord {
  const cust = customerMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    poNumber: row.po_number,
    externalPoNumber: row.external_po_number,
    quotationId: row.quotation_id,
    quotationNumber: row.quotation_id
      ? (quotationMap.get(row.quotation_id) ?? null)
      : null,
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
    poDate: row.po_date,
    expectedDeliveryDate: row.expected_delivery_date,
    shippingAddress: row.shipping_address,
    billingAddress: row.billing_address,
    paymentTermsLabel: row.payment_terms_label,
    paymentTermsDays: row.payment_terms_days,
    currency: row.currency,
    subtotal: roundMoney(row.subtotal, "subtotal").toFixed(2),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "discountValue").toFixed(2),
    discountTotal: roundMoney(row.discount_total, "discountTotal").toFixed(2),
    taxBase: roundMoney(row.tax_base, "taxBase").toFixed(2),
    taxTotal: roundMoney(row.tax_total, "taxTotal").toFixed(2),
    grandTotal: roundMoney(row.grand_total, "grandTotal").toFixed(2),
    status: row.status,
    sourceDocumentId: row.source_document_id,
    notes: row.notes,
    verifiedAt: row.verified_at,
    verifiedBy: row.verified_by,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPoItemRow(row: RawPoItemRow): PurchaseOrderLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    purchaseOrderId: row.purchase_order_id,
    quotationItemId: row.quotation_item_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    descriptionSnapshot: row.description_snapshot,
    unitSnapshot: row.unit_snapshot,
    itemTypeSnapshot: row.item_type_snapshot,
    quantity: toDecimal(row.quantity, "quantity").toFixed(4),
    unitPrice: roundMoney(row.unit_price, "unitPrice").toFixed(2),
    costPriceSnapshot: roundMoney(
      row.cost_price_snapshot,
      "costPriceSnapshot",
    ).toFixed(2),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "discountValue").toFixed(2),
    discountAmount: roundMoney(row.discount_amount, "discountAmount").toFixed(2),
    taxRateId: row.tax_rate_id,
    taxRatePercent: toDecimal(row.tax_rate_percent, "taxRatePercent").toFixed(4),
    taxAmount: roundMoney(row.tax_amount, "taxAmount").toFixed(2),
    lineSubtotal: roundMoney(row.line_subtotal, "lineSubtotal").toFixed(2),
    lineTotal: roundMoney(row.line_total, "lineTotal").toFixed(2),
    notes: row.notes,
  };
}

export interface ListPurchaseOrdersOptions {
  status?: PoStatus;
  search?: string;
  customerId?: string;
}

export async function listPurchaseOrders(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListPurchaseOrdersOptions = {},
): Promise<PurchaseOrderRecord[]> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["po.manage"]);

  let query = supabase
    .from("purchase_orders")
    .select("*")
    .eq("company_id", session.company.id)
    .order("po_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.status) {
    query = query.eq("status", options.status);
  }
  if (options.customerId) {
    query = query.eq("customer_id", options.customerId);
  }

  const { data: rows, error } = await query.returns<RawPoRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load Customer POs: ${error.message}`,
      "PO_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const customerIds = Array.from(new Set(list.map((po) => po.customer_id)));
  const quotationIds = Array.from(
    new Set(list.map((po) => po.quotation_id).filter(Boolean) as string[]),
  );

  const [customersRes, contactsRes, usersRes, quotationsRes] = await Promise.all([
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
    quotationIds.length > 0
      ? supabase
          .from("quotations")
          .select("id, quotation_number")
          .eq("company_id", session.company.id)
          .in("id", quotationIds)
          .returns<{ id: string; quotation_number: string }[]>()
      : Promise.resolve({ data: [] as { id: string; quotation_number: string }[] }),
  ]);

  const customerMap = new Map(
    (customersRes.data ?? []).map((c) => [c.id, c]),
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c.name]),
  );
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );
  const quotationMap = new Map(
    (quotationsRes.data ?? []).map((q) => [q.id, q.quotation_number]),
  );

  let mapped = list.map((row) =>
    mapPoRow(row, customerMap, contactMap, userMap, quotationMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (po) =>
        po.poNumber.toLowerCase().includes(search) ||
        (po.externalPoNumber ?? "").toLowerCase().includes(search) ||
        po.customerName.toLowerCase().includes(search) ||
        po.customerCode.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getPurchaseOrderDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  poId: string,
): Promise<PurchaseOrderDetailData> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["po.manage"]);

  const { data: row, error } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", poId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawPoRow>();

  if (error || !row) {
    throw new NotFoundError("Customer PO not found.");
  }

  const [
    itemsRes,
    customerRes,
    contactRes,
    usersRes,
    quotationRes,
    docsRes,
    salesOrdersRes,
    prsRes,
  ] = await Promise.all([
      supabase
        .from("purchase_order_items")
        .select("*")
        .eq("purchase_order_id", row.id)
        .eq("company_id", session.company.id)
        .order("line_no", { ascending: true })
        .returns<RawPoItemRow[]>(),
      supabase
        .from("customers")
        .select("id, company_name, customer_code, address, npwp")
        .eq("id", row.customer_id)
        .eq("company_id", session.company.id)
        .maybeSingle<{
          id: string;
          company_name: string;
          customer_code: string;
          address: string;
          npwp: string | null;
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
      row.quotation_id
        ? supabase
            .from("quotations")
            .select("id, quotation_number")
            .eq("id", row.quotation_id)
            .eq("company_id", session.company.id)
            .maybeSingle<{ id: string; quotation_number: string }>()
        : Promise.resolve({ data: null }),
      supabase
        .from("documents")
        .select("*")
        .eq("company_id", session.company.id)
        .eq("purchase_order_id", row.id)
        .eq("is_archived", false)
        .order("uploaded_at", { ascending: false })
        .returns<Parameters<typeof mapDocumentRow>[0][]>(),
      supabase
        .from("sales_orders")
        .select("id, so_number, status")
        .eq("company_id", session.company.id)
        .eq("purchase_order_id", row.id)
        .order("created_at", { ascending: false })
        .returns<{ id: string; so_number: string; status: SalesOrderStatus }[]>(),
      supabase
        .from("purchase_requests")
        .select("id, pr_number, status")
        .eq("company_id", session.company.id)
        .eq("purchase_order_id", row.id)
        .order("created_at", { ascending: false })
        .returns<
          { id: string; pr_number: string; status: PurchaseRequestStatus }[]
        >(),
    ]);

  const customerMap = new Map(
    customerRes.data ? [[customerRes.data.id, customerRes.data]] : [],
  );
  const contactMap = new Map(
    contactRes.data ? [[contactRes.data.id, contactRes.data.name]] : [],
  );
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );
  const quotationMap = new Map(
    quotationRes.data
      ? [[quotationRes.data.id, quotationRes.data.quotation_number]]
      : [],
  );

  const attachments = (docsRes.data ?? []).map(mapDocumentRow);
  const sourceDocument =
    attachments.find((d) => d.id === row.source_document_id) ?? null;

  return {
    purchaseOrder: mapPoRow(row, customerMap, contactMap, userMap, quotationMap),
    items: (itemsRes.data ?? []).map(mapPoItemRow),
    sourceDocument,
    attachments,
    customerAddress: customerRes.data?.address ?? null,
    customerNpwp: customerRes.data?.npwp ?? null,
    linkedSalesOrders: (salesOrdersRes.data ?? []).map((s) => ({
      id: s.id,
      soNumber: s.so_number,
      status: s.status,
    })),
    linkedPurchaseRequests: (prsRes.data ?? []).map((p) => ({
      id: p.id,
      prNumber: p.pr_number,
      status: p.status,
    })),
  };
}

/**
 * Creates a Manual Customer PO with server-resolved snapshots & decimal totals.
 */
export async function createPurchaseOrder(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PurchaseOrderRecord> {
  assertPermission(session, "po.manage");
  const parsed = purchaseOrderCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Customer PO input.",
    );
  }
  const input = parsed.data;

  const { totals, resolvedLines, customerBillingAddress } =
    await resolveTransactionItemsAndTotals(supabase, session, input);

  const poNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "PO",
    input.poDate,
  );

  const { data: createdHeader, error: headerErr } = await supabase
    .from("purchase_orders")
    .insert({
      company_id: session.company.id,
      po_number: poNumber,
      external_po_number: input.externalPoNumber,
      quotation_id: null,
      customer_id: input.customerId,
      customer_contact_id: input.customerContactId,
      sales_person_id: session.user.id,
      po_date: input.poDate,
      expected_delivery_date: input.expectedDeliveryDate,
      shipping_address: input.shippingAddress,
      billing_address: input.billingAddress ?? customerBillingAddress,
      payment_terms_label: input.paymentTermsLabel,
      payment_terms_days: input.paymentTermsDays,
      currency: input.currency.toUpperCase(),
      subtotal: totals.subtotal,
      discount_type: input.headerDiscountType,
      discount_value: roundMoney(
        input.headerDiscountValue,
        "headerDiscountValue",
      ).toFixed(2),
      discount_total: totals.discountTotal,
      tax_base: totals.taxBase,
      tax_total: totals.taxTotal,
      grand_total: totals.grandTotal,
      status: "received",
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawPoRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create Customer PO: ${headerErr?.message ?? "unknown"}`,
      "PO_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase
    .from("purchase_order_items")
    .insert(
      resolvedLines.map((line) => ({
        company_id: session.company.id,
        purchase_order_id: createdHeader.id,
        quotation_item_id: null,
        ...line,
      })),
    );

  if (itemsErr) {
    throw new DomainError(
      `PO header saved, but failed to insert items: ${itemsErr.message}`,
      "PO_ITEMS_CREATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "purchase_order",
    entityId: createdHeader.id,
    entityNumber: createdHeader.po_number,
    purchaseOrderId: createdHeader.id,
    action: "po.created",
    newValues: {
      poNumber: createdHeader.po_number,
      externalPoNumber: createdHeader.external_po_number,
      customerId: createdHeader.customer_id,
      grandTotal: totals.grandTotal,
      itemCount: resolvedLines.length,
    },
  });

  return mapPoRow(
    createdHeader,
    new Map(),
    new Map(),
    new Map(),
    new Map(),
  );
}

/**
 * Converts an Approved Quotation into a Customer PO, preserving historical price/cost/tax snapshots
 * and linking `quotation_id` + `purchase_order_items.quotation_item_id`.
 */
export async function convertQuotationToPurchaseOrder(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PurchaseOrderRecord> {
  assertPermission(session, "po.manage");
  const parsed = convertQuotationToPoSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Quotation conversion input.",
    );
  }
  const input = parsed.data;

  const { data: qt, error: qtErr } = await supabase
    .from("quotations")
    .select("*")
    .eq("id", input.quotationId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      company_id: string;
      quotation_number: string;
      customer_id: string;
      customer_contact_id: string | null;
      sales_person_id: string | null;
      payment_terms_label: string;
      payment_terms_days: number;
      currency: string;
      subtotal: string | number;
      discount_type: DiscountType;
      discount_value: string | number;
      discount_total: string | number;
      tax_base: string | number;
      tax_total: string | number;
      grand_total: string | number;
      status: QuotationStatus;
      notes: string | null;
    }>();

  if (qtErr || !qt) {
    throw new NotFoundError("Source Quotation not found.");
  }

  if (qt.status !== "approved") {
    throw new DocumentStateError(
      `Only Approved quotations can be converted to Customer PO (current status: '${qt.status}').`,
    );
  }

  const [qtItemsRes, customerRes] = await Promise.all([
    supabase
      .from("quotation_items")
      .select("*")
      .eq("quotation_id", qt.id)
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
      .from("customers")
      .select("id, address, billing_address, shipping_address, archived_at")
      .eq("id", qt.customer_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        address: string;
        billing_address: string | null;
        shipping_address: string | null;
        archived_at: string | null;
      }>(),
  ]);

  if (!customerRes.data) {
    throw new NotFoundError("Customer linked to Quotation was not found.");
  }
  if (customerRes.data.archived_at) {
    throw new ValidationError(
      "Cannot convert quotation for an archived customer.",
    );
  }

  const qtItems = qtItemsRes.data ?? [];
  if (qtItems.length === 0) {
    throw new ValidationError("Source Quotation has no line items.");
  }

  const poNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "PO",
    input.poDate,
  );

  const resolvedShippingAddress =
    input.shippingAddress ??
    customerRes.data.shipping_address ??
    customerRes.data.address;
  const resolvedBillingAddress =
    input.billingAddress ??
    customerRes.data.billing_address ??
    customerRes.data.address;

  const { data: createdHeader, error: headerErr } = await supabase
    .from("purchase_orders")
    .insert({
      company_id: session.company.id,
      po_number: poNumber,
      external_po_number: input.externalPoNumber,
      quotation_id: qt.id,
      customer_id: qt.customer_id,
      customer_contact_id: qt.customer_contact_id,
      sales_person_id: qt.sales_person_id ?? session.user.id,
      po_date: input.poDate,
      expected_delivery_date: input.expectedDeliveryDate,
      shipping_address: resolvedShippingAddress,
      billing_address: resolvedBillingAddress,
      payment_terms_label: qt.payment_terms_label,
      payment_terms_days: qt.payment_terms_days,
      currency: qt.currency,
      subtotal: qt.subtotal,
      discount_type: qt.discount_type,
      discount_value: qt.discount_value,
      discount_total: qt.discount_total,
      tax_base: qt.tax_base,
      tax_total: qt.tax_total,
      grand_total: qt.grand_total,
      status: "received",
      notes: input.notes ?? qt.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawPoRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to convert Quotation to PO: ${headerErr?.message ?? "unknown"}`,
      "PO_CONVERT_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase
    .from("purchase_order_items")
    .insert(
      qtItems.map((item) => ({
        company_id: session.company.id,
        purchase_order_id: createdHeader.id,
        quotation_item_id: item.id,
        line_no: item.line_no,
        product_id: item.product_id,
        sku_snapshot: item.sku_snapshot,
        product_name_snapshot: item.product_name_snapshot,
        description_snapshot: item.description_snapshot,
        unit_snapshot: item.unit_snapshot,
        item_type_snapshot: item.item_type_snapshot,
        quantity: item.quantity,
        unit_price: item.unit_price,
        cost_price_snapshot: item.cost_price_snapshot,
        discount_type: item.discount_type,
        discount_value: item.discount_value,
        discount_amount: item.discount_amount,
        tax_rate_id: item.tax_rate_id,
        tax_rate_percent: item.tax_rate_percent,
        tax_amount: item.tax_amount,
        line_subtotal: item.line_subtotal,
        line_total: item.line_total,
        notes: item.notes,
      })),
    );

  if (itemsErr) {
    throw new DomainError(
      `PO header created, but failed to copy Quotation items: ${itemsErr.message}`,
      "PO_CONVERT_ITEMS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "purchase_order",
    entityId: createdHeader.id,
    entityNumber: createdHeader.po_number,
    purchaseOrderId: createdHeader.id,
    action: "po.converted_from_quotation",
    newValues: {
      poNumber: createdHeader.po_number,
      externalPoNumber: createdHeader.external_po_number,
      quotationId: qt.id,
      quotationNumber: qt.quotation_number,
      grandTotal: createdHeader.grand_total,
    },
  });

  return mapPoRow(
    createdHeader,
    new Map(),
    new Map(),
    new Map(),
    new Map([[qt.id, qt.quotation_number]]),
  );
}

/**
 * Edits a Customer PO ONLY while in initial `received` status.
 */
export async function updatePurchaseOrder(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PurchaseOrderRecord> {
  assertPermission(session, "po.manage");
  const parsed = purchaseOrderUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Customer PO update.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", input.id)
    .eq("company_id", session.company.id)
    .maybeSingle<RawPoRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Customer PO not found.");
  }

  if (existing.status !== "received") {
    throw new ImmutableDocumentError(
      `Customer PO ${existing.po_number} (${existing.status}) is locked once verified or processed.`,
    );
  }

  const { totals, resolvedLines } = await resolveTransactionItemsAndTotals(
    supabase,
    session,
    input,
  );

  const { error: delErr } = await supabase
    .from("purchase_order_items")
    .delete()
    .eq("purchase_order_id", existing.id)
    .eq("company_id", session.company.id);

  if (delErr) {
    throw new DomainError(
      `Failed to replace PO items: ${delErr.message}`,
      "PO_ITEMS_REPLACE_FAILED",
      500,
    );
  }

  const { error: insErr } = await supabase.from("purchase_order_items").insert(
    resolvedLines.map((line) => ({
      company_id: session.company.id,
      purchase_order_id: existing.id,
      quotation_item_id: null,
      ...line,
    })),
  );

  if (insErr) {
    throw new DomainError(
      `Failed to save updated PO items: ${insErr.message}`,
      "PO_ITEMS_REPLACE_FAILED",
      500,
    );
  }

  const { data: updated, error: updErr } = await supabase
    .from("purchase_orders")
    .update({
      external_po_number: input.externalPoNumber,
      customer_id: input.customerId,
      customer_contact_id: input.customerContactId,
      po_date: input.poDate,
      expected_delivery_date: input.expectedDeliveryDate,
      shipping_address: input.shippingAddress,
      billing_address: input.billingAddress,
      payment_terms_label: input.paymentTermsLabel,
      payment_terms_days: input.paymentTermsDays,
      currency: input.currency.toUpperCase(),
      subtotal: totals.subtotal,
      discount_type: input.headerDiscountType,
      discount_value: roundMoney(
        input.headerDiscountValue,
        "headerDiscountValue",
      ).toFixed(2),
      discount_total: totals.discountTotal,
      tax_base: totals.taxBase,
      tax_total: totals.taxTotal,
      grand_total: totals.grandTotal,
      notes: input.notes,
      updated_by: session.user.id,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawPoRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Customer PO: ${updErr?.message ?? "unknown"}`,
      "PO_UPDATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "purchase_order",
    entityId: updated.id,
    entityNumber: updated.po_number,
    purchaseOrderId: updated.id,
    action: "po.updated",
    oldValues: {
      externalPoNumber: existing.external_po_number,
      grandTotal: existing.grand_total,
    },
    newValues: {
      externalPoNumber: updated.external_po_number,
      grandTotal: updated.grand_total,
    },
  });

  return mapPoRow(updated, new Map(), new Map(), new Map(), new Map());
}

/**
 * Uploads Customer PO PDF/scan into Object Storage, registers in `documents`,
 * and optionally sets `purchase_orders.source_document_id`.
 */
export async function attachPurchaseOrderSourceDocument(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  poId: string,
  file: {
    fileName: string;
    mimeType: string;
    fileBytes: Uint8Array;
    notes?: string | null;
    setAsSourceDocument?: boolean;
  },
): Promise<StoredDocumentMetadata> {
  assertPermission(session, "po.manage");

  const { data: po, error: poErr } = await supabase
    .from("purchase_orders")
    .select("id, po_number, source_document_id")
    .eq("id", poId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      po_number: string;
      source_document_id: string | null;
    }>();

  if (poErr || !po) {
    throw new NotFoundError("Customer PO not found.");
  }

  const doc = await uploadDocumentRecord(
    supabase,
    adminStorageClient,
    session,
    {
      documentType: "customer_po",
      referenceType: "purchase_order",
      referenceId: po.id,
      purchaseOrderId: po.id,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileBytes: file.fileBytes,
      notes: file.notes ?? null,
    },
  );

  if (file.setAsSourceDocument !== false) {
    const { error: linkErr } = await supabase
      .from("purchase_orders")
      .update({
        source_document_id: doc.id,
        updated_by: session.user.id,
      })
      .eq("id", po.id)
      .eq("company_id", session.company.id);

    if (linkErr) {
      throw new DomainError(
        `Document uploaded, but failed to link to Customer PO: ${linkErr.message}`,
        "PO_DOC_LINK_FAILED",
        500,
      );
    }
  }

  return doc;
}

const DOWNSTREAM_TABLES_CHECKING_ACTIVE: readonly {
  table: string;
  label: string;
}[] = [
  { table: "sales_orders", label: "Sales Order" },
  { table: "purchase_requests", label: "Purchase Request" },
  { table: "delivery_orders", label: "Surat Jalan" },
  { table: "bast", label: "BAST" },
  { table: "delivery_receipts", label: "Delivery Receipt" },
  { table: "proforma_invoices", label: "Proforma Invoice" },
  { table: "invoices", label: "Invoice" },
  { table: "payments", label: "Payment" },
];

async function assertNoActiveDownstreamDocuments(
  supabase: SupabaseClient,
  companyId: string,
  poId: string,
): Promise<void> {
  const results = await Promise.all(
    DOWNSTREAM_TABLES_CHECKING_ACTIVE.map(async ({ table, label }) => {
      const { count, error } = await supabase
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("purchase_order_id", poId)
        .neq("status", "cancelled");

      if (error) {
        throw new DomainError(
          `Failed to verify downstream ${label} records: ${error.message}`,
          "PO_CANCEL_GUARD_FAILED",
          500,
        );
      }
      return { label, count: count ?? 0 };
    }),
  );

  const blocking = results
    .filter((r) => r.count > 0)
    .map((r) => `${r.label} (${r.count})`);

  if (blocking.length > 0) {
    throw new DocumentStateError(
      `Cannot cancel Customer PO while active downstream documents exist: ${blocking.join(", ")}. Cancel downstream documents first.`,
    );
  }
}

export async function transitionPurchaseOrderStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PurchaseOrderRecord> {
  const parsed = purchaseOrderStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid PO status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", input.purchaseOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawPoRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Customer PO not found.");
  }

  assertPurchaseOrderTransition(existing.status, input.nextStatus);

  if (input.nextStatus === "cancelled") {
    if (existing.status === "received") {
      assertPermission(session, "po.manage");
    } else {
      assertPermission(session, "document.cancel_final");
    }
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }
    await assertNoActiveDownstreamDocuments(
      supabase,
      session.company.id,
      existing.id,
    );
  } else {
    assertPermission(session, "po.manage");
  }

  if (input.nextStatus === "completed") {
    const [fulfillmentRes, finRes] = await Promise.all([
      supabase
        .from("v_po_item_fulfillment")
        .select(
          "item_type_snapshot, ordered_qty, delivered_qty, bast_qty, invoiced_qty",
        )
        .eq("company_id", session.company.id)
        .eq("purchase_order_id", existing.id)
        .returns<
          {
            item_type_snapshot: ProductItemType;
            ordered_qty: string | number;
            delivered_qty: string | number;
            bast_qty: string | number;
            invoiced_qty: string | number;
          }[]
        >(),
      supabase
        .from("v_po_financial_summary")
        .select("outstanding_value")
        .eq("company_id", session.company.id)
        .eq("purchase_order_id", existing.id)
        .maybeSingle<{ outstanding_value: string | number }>(),
    ]);

    const items = fulfillmentRes.data ?? [];
    const incompleteFulfillment = items.some((item) => {
      const ordered = toDecimal(item.ordered_qty, "ordered_qty");
      const fulfilled =
        item.item_type_snapshot === "service"
          ? toDecimal(item.bast_qty, "bast_qty")
          : toDecimal(item.delivered_qty, "delivered_qty");
      const invoiced = toDecimal(item.invoiced_qty, "invoiced_qty");
      return fulfilled.lt(ordered) || invoiced.lt(ordered);
    });

    const outstanding = toDecimal(
      finRes.data?.outstanding_value ?? 0,
      "outstanding_value",
    );

    if (incompleteFulfillment || outstanding.gt(0)) {
      if (!input.reason || input.reason.trim().length < 5) {
        throw new DocumentStateError(
          "Cannot mark PO as completed while items remain unfulfilled/uninvoiced or invoice balance is outstanding. Admins may provide a manual closure reason.",
        );
      }
      assertRole(session, ["admin"]);
    }
  }

  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };

  if (input.nextStatus === "verified") {
    updatePayload.verified_at = nowIso;
    updatePayload.verified_by = session.user.id;
  } else if (input.nextStatus === "completed") {
    updatePayload.completed_at = nowIso;
  } else if (input.nextStatus === "cancelled") {
    updatePayload.cancelled_at = nowIso;
    updatePayload.cancelled_by = session.user.id;
    updatePayload.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("purchase_orders")
    .update(updatePayload)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawPoRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Customer PO status: ${updErr?.message ?? "unknown"}`,
      "PO_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "purchase_order",
    entityId: updated.id,
    entityNumber: updated.po_number,
    purchaseOrderId: updated.id,
    action: `po.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapPoRow(updated, new Map(), new Map(), new Map(), new Map());
}

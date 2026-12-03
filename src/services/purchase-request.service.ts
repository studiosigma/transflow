import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import { assertRole, canViewPricing } from "@/lib/auth/permissions";
import { roundMoney, roundQty, toDecimal } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  purchaseRequestCreateSchema,
  purchaseRequestStatusTransitionSchema,
} from "@/lib/validators/sales-order";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import type {
  PoStatus,
  PurchaseRequestDetailData,
  PurchaseRequestLineItemRecord,
  PurchaseRequestRecord,
  PurchaseRequestStatus,
  SalesOrderStatus,
  UserSessionContext,
} from "@/types/domain";

const PR_ALLOWED_TRANSITIONS: Record<
  PurchaseRequestStatus,
  readonly PurchaseRequestStatus[]
> = {
  draft: ["submitted", "approved", "cancelled"],
  submitted: ["approved", "cancelled"],
  approved: ["ordered", "cancelled"],
  ordered: ["received", "cancelled"],
  received: [],
  cancelled: [],
};

export function assertPurchaseRequestTransition(
  currentStatus: PurchaseRequestStatus,
  nextStatus: PurchaseRequestStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Purchase Request is already in '${currentStatus}' status.`,
    );
  }
  const allowed = PR_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Purchase Request from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

const PR_NON_FINANCIAL_COLS =
  "id, company_id, pr_number, purchase_order_id, sales_order_id, requester_id, pr_date, required_date, supplier_name, supplier_contact, currency, status, approved_at, notes, cancelled_at, cancellation_reason, created_at, updated_at";
const PR_ALL_COLS = `${PR_NON_FINANCIAL_COLS}, estimated_total`;

const PR_ITEM_NON_FINANCIAL_COLS =
  "id, company_id, purchase_request_id, purchase_order_item_id, sales_order_item_id, line_no, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, quantity, notes";
const PR_ITEM_ALL_COLS = `${PR_ITEM_NON_FINANCIAL_COLS}, estimated_unit_cost, line_total`;

interface RawPrRow {
  id: string;
  company_id: string;
  pr_number: string;
  purchase_order_id: string;
  sales_order_id: string | null;
  requester_id: string | null;
  pr_date: string;
  required_date: string | null;
  supplier_name: string | null;
  supplier_contact: string | null;
  currency: string;
  estimated_total?: string | number;
  status: PurchaseRequestStatus;
  approved_at: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface RawPrItemRow {
  id: string;
  company_id: string;
  purchase_request_id: string;
  purchase_order_item_id: string | null;
  sales_order_item_id: string | null;
  line_no: number;
  product_id: string | null;
  sku_snapshot: string;
  product_name_snapshot: string;
  unit_snapshot: string;
  quantity: string | number;
  estimated_unit_cost?: string | number;
  line_total?: string | number;
  notes: string | null;
}

function mapPrRow(
  row: RawPrRow,
  showPricing: boolean,
  poMap: Map<string, string>,
  soMap: Map<string, string>,
  userMap: Map<string, string>,
): PurchaseRequestRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    prNumber: row.pr_number,
    purchaseOrderId: row.purchase_order_id,
    poNumber: poMap.get(row.purchase_order_id) ?? "",
    salesOrderId: row.sales_order_id,
    soNumber: row.sales_order_id ? (soMap.get(row.sales_order_id) ?? null) : null,
    requesterId: row.requester_id,
    requesterName: row.requester_id
      ? (userMap.get(row.requester_id) ?? null)
      : null,
    prDate: row.pr_date,
    requiredDate: row.required_date,
    supplierName: row.supplier_name,
    supplierContact: row.supplier_contact,
    currency: row.currency,
    estimatedTotal:
      showPricing && row.estimated_total !== undefined
        ? roundMoney(row.estimated_total, "estimatedTotal").toFixed(2)
        : null,
    status: row.status,
    approvedAt: row.approved_at,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPrItemRow(
  row: RawPrItemRow,
  showPricing: boolean,
): PurchaseRequestLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    purchaseRequestId: row.purchase_request_id,
    purchaseOrderItemId: row.purchase_order_item_id,
    salesOrderItemId: row.sales_order_item_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    unitSnapshot: row.unit_snapshot,
    quantity: toDecimal(row.quantity, "quantity").toFixed(4),
    estimatedUnitCost:
      showPricing && row.estimated_unit_cost !== undefined
        ? roundMoney(row.estimated_unit_cost, "estimatedUnitCost").toFixed(2)
        : null,
    lineTotal:
      showPricing && row.line_total !== undefined
        ? roundMoney(row.line_total, "lineTotal").toFixed(2)
        : null,
    notes: row.notes,
  };
}

export interface ListPurchaseRequestsOptions {
  purchaseOrderId?: string;
  salesOrderId?: string;
  status?: PurchaseRequestStatus;
}

export async function listPurchaseRequests(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListPurchaseRequestsOptions = {},
): Promise<PurchaseRequestRecord[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  let query = supabase
    .from("purchase_requests")
    .select(showPricing ? PR_ALL_COLS : PR_NON_FINANCIAL_COLS)
    .eq("company_id", session.company.id)
    .order("pr_date", { ascending: false })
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

  const { data: rows, error } = await query.returns<RawPrRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load Purchase Requests: ${error.message}`,
      "PR_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const poIds = Array.from(new Set(list.map((p) => p.purchase_order_id)));
  const soIds = Array.from(
    new Set(list.map((p) => p.sales_order_id).filter(Boolean) as string[]),
  );

  const [posRes, sosRes, usersRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<{ id: string; po_number: string }[]>(),
    soIds.length > 0
      ? supabase
          .from("sales_orders")
          .select("id, so_number")
          .eq("company_id", session.company.id)
          .in("id", soIds)
          .returns<{ id: string; so_number: string }[]>()
      : Promise.resolve({ data: [] as { id: string; so_number: string }[] }),
    supabase
      .from("users")
      .select("id, full_name")
      .eq("company_id", session.company.id)
      .returns<{ id: string; full_name: string }[]>(),
  ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p.po_number]));
  const soMap = new Map((sosRes.data ?? []).map((s) => [s.id, s.so_number]));
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );

  return list.map((row) => mapPrRow(row, showPricing, poMap, soMap, userMap));
}

export async function getPurchaseRequestDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  prId: string,
): Promise<PurchaseRequestDetailData> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  const { data: row, error } = await supabase
    .from("purchase_requests")
    .select(showPricing ? PR_ALL_COLS : PR_NON_FINANCIAL_COLS)
    .eq("id", prId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawPrRow>();

  if (error || !row) {
    throw new NotFoundError("Purchase Request not found.");
  }

  const [itemsRes, poRes, soRes, usersRes] = await Promise.all([
    supabase
      .from("purchase_request_items")
      .select(showPricing ? PR_ITEM_ALL_COLS : PR_ITEM_NON_FINANCIAL_COLS)
      .eq("purchase_request_id", row.id)
      .eq("company_id", session.company.id)
      .order("line_no", { ascending: true })
      .returns<RawPrItemRow[]>(),
    supabase
      .from("purchase_orders")
      .select("id, po_number")
      .eq("id", row.purchase_order_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; po_number: string }>(),
    row.sales_order_id
      ? supabase
          .from("sales_orders")
          .select("id, so_number")
          .eq("id", row.sales_order_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; so_number: string }>()
      : Promise.resolve({ data: null }),
    supabase
      .from("users")
      .select("id, full_name")
      .eq("company_id", session.company.id)
      .returns<{ id: string; full_name: string }[]>(),
  ]);

  const poMap = new Map(
    poRes.data ? [[poRes.data.id, poRes.data.po_number]] : [],
  );
  const soMap = new Map(
    soRes.data ? [[soRes.data.id, soRes.data.so_number]] : [],
  );
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );

  return {
    purchaseRequest: mapPrRow(row, showPricing, poMap, soMap, userMap),
    items: (itemsRes.data ?? []).map((item) => mapPrItemRow(item, showPricing)),
  };
}

export async function createPurchaseRequest(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PurchaseRequestRecord> {
  assertRole(session, ["admin", "sales", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  const parsed = purchaseRequestCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Purchase Request input.",
    );
  }
  const input = parsed.data;

  const { data: po, error: poErr } = await supabase
    .from("purchase_orders")
    .select("id, po_number, currency, status")
    .eq("id", input.purchaseOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      po_number: string;
      currency: string;
      status: PoStatus;
    }>();

  if (poErr || !po) {
    throw new NotFoundError("Customer PO not found.");
  }
  if (po.status === "received" || po.status === "cancelled") {
    throw new DocumentStateError(
      `Cannot create Purchase Request for '${po.status}' Customer PO.`,
    );
  }

  let linkedSoNumber: string | null = null;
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
    if (so.status === "cancelled") {
      throw new DocumentStateError(
        "Cannot create Purchase Request for a cancelled Sales Order.",
      );
    }
    linkedSoNumber = so.so_number;
  }

  const { data: poItems } = await supabase
    .from("purchase_order_items")
    .select(
      "id, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, cost_price_snapshot",
    )
    .eq("purchase_order_id", po.id)
    .eq("company_id", session.company.id)
    .returns<
      {
        id: string;
        product_id: string | null;
        sku_snapshot: string;
        product_name_snapshot: string;
        unit_snapshot: string;
        cost_price_snapshot: string | number;
      }[]
    >();

  const poItemMap = new Map((poItems ?? []).map((i) => [i.id, i]));

  let estimatedTotal = new Decimal(0);
  const resolvedItems = input.items.map((line, idx) => {
    const poi = poItemMap.get(line.purchaseOrderItemId);
    if (!poi) {
      throw new NotFoundError(
        `PO item ${line.purchaseOrderItemId} does not belong to PO ${po.po_number}.`,
      );
    }

    const qty = roundQty(line.quantity, "pr_quantity");
    // Warehouse never supplies or inspects estimated cost; server defaults to PO cost snapshot
    const unitCost =
      showPricing && line.estimatedUnitCost !== undefined
        ? roundMoney(line.estimatedUnitCost, "estimatedUnitCost")
        : roundMoney(poi.cost_price_snapshot, "costPriceSnapshot");
    const lineTotal = roundMoney(qty.mul(unitCost), "lineTotal");
    estimatedTotal = estimatedTotal.add(lineTotal);

    return {
      line_no: idx + 1,
      purchase_order_item_id: poi.id,
      sales_order_item_id: line.salesOrderItemId,
      product_id: poi.product_id,
      sku_snapshot: poi.sku_snapshot,
      product_name_snapshot: poi.product_name_snapshot,
      unit_snapshot: poi.unit_snapshot,
      quantity: qty.toFixed(4),
      estimated_unit_cost: unitCost.toFixed(2),
      line_total: lineTotal.toFixed(2),
      notes: line.notes,
    };
  });

  const prNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "PR",
    input.prDate,
  );

  const { data: createdHeader, error: headerErr } = await supabase
    .from("purchase_requests")
    .insert({
      company_id: session.company.id,
      pr_number: prNumber,
      purchase_order_id: po.id,
      sales_order_id: input.salesOrderId,
      requester_id: session.user.id,
      pr_date: input.prDate,
      required_date: input.requiredDate,
      supplier_name: input.supplierName,
      supplier_contact: input.supplierContact,
      currency: po.currency,
      estimated_total: roundMoney(estimatedTotal, "estimatedTotal").toFixed(2),
      status: "draft",
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select(showPricing ? PR_ALL_COLS : PR_NON_FINANCIAL_COLS)
    .single<RawPrRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create Purchase Request: ${headerErr?.message ?? "unknown"}`,
      "PR_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase
    .from("purchase_request_items")
    .insert(
      resolvedItems.map((line) => ({
        company_id: session.company.id,
        purchase_request_id: createdHeader.id,
        ...line,
      })),
    );

  if (itemsErr) {
    throw new DomainError(
      `Purchase Request saved, but failed to insert items: ${itemsErr.message}`,
      "PR_ITEMS_CREATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "purchase_request",
    entityId: createdHeader.id,
    entityNumber: createdHeader.pr_number,
    purchaseOrderId: po.id,
    action: "pr.created",
    newValues: {
      prNumber: createdHeader.pr_number,
      poNumber: po.po_number,
      salesOrderId: input.salesOrderId,
      itemCount: resolvedItems.length,
    },
  });

  return mapPrRow(
    createdHeader,
    showPricing,
    new Map([[po.id, po.po_number]]),
    linkedSoNumber && input.salesOrderId
      ? new Map([[input.salesOrderId, linkedSoNumber]])
      : new Map(),
    new Map([[session.user.id, session.user.fullName]]),
  );
}

export async function transitionPurchaseRequestStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PurchaseRequestRecord> {
  assertRole(session, ["admin", "sales", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  const parsed = purchaseRequestStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid PR status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("purchase_requests")
    .select(showPricing ? PR_ALL_COLS : PR_NON_FINANCIAL_COLS)
    .eq("id", input.purchaseRequestId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawPrRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Purchase Request not found.");
  }

  assertPurchaseRequestTransition(existing.status, input.nextStatus);

  if (
    (input.nextStatus === "approved" || input.nextStatus === "ordered") &&
    session.user.role === "warehouse"
  ) {
    throw new PermissionDeniedError(
      "Warehouse role cannot approve or issue supplier orders for Purchase Requests.",
    );
  }

  if (input.nextStatus === "cancelled") {
    if (existing.status !== "draft" && session.user.role === "warehouse") {
      throw new PermissionDeniedError(
        "Only Admin or Sales can cancel a submitted/approved Purchase Request.",
      );
    }
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }
  }

  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };

  if (input.supplierName !== undefined && input.supplierName !== null) {
    updatePayload.supplier_name = input.supplierName;
  }
  if (input.supplierContact !== undefined && input.supplierContact !== null) {
    updatePayload.supplier_contact = input.supplierContact;
  }

  if (input.nextStatus === "approved") {
    updatePayload.approved_at = nowIso;
    updatePayload.approved_by = session.user.id;
  } else if (input.nextStatus === "cancelled") {
    updatePayload.cancelled_at = nowIso;
    updatePayload.cancelled_by = session.user.id;
    updatePayload.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("purchase_requests")
    .update(updatePayload)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select(showPricing ? PR_ALL_COLS : PR_NON_FINANCIAL_COLS)
    .single<RawPrRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Purchase Request status: ${updErr?.message ?? "unknown"}`,
      "PR_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "purchase_request",
    entityId: updated.id,
    entityNumber: updated.pr_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `pr.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapPrRow(updated, showPricing, new Map(), new Map(), new Map());
}

import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import {
  assertPermission,
  assertRole,
  canViewPricing,
} from "@/lib/auth/permissions";
import { roundQty, toDecimal } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  ImmutableDocumentError,
  NotFoundError,
  QuantityExceededError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  bastCreateSchema,
  bastStatusTransitionSchema,
  bastUpdateSchema,
} from "@/lib/validators/bast";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import { mapDocumentRow, uploadDocumentRecord } from "@/services/storage.service";
import type {
  BastDetailData,
  BastItemAvailability,
  BastLineItemRecord,
  BastRecord,
  BastStatus,
  DeliveryReceiptRecord,
  DeliveryStatus,
  PoStatus,
  ProductItemType,
  SalesOrderStatus,
  StoredDocumentMetadata,
  UserSessionContext,
} from "@/types/domain";

const BAST_ALLOWED_TRANSITIONS: Record<BastStatus, readonly BastStatus[]> = {
  draft: ["issued", "cancelled"],
  issued: ["signed", "cancelled"],
  signed: ["completed"],
  completed: [],
  cancelled: [],
};

const BAST_ALLOCATED_STATUSES = new Set<BastStatus>([
  "issued",
  "signed",
  "completed",
]);

const BAST_FINAL_LOCKED_STATUSES = new Set<BastStatus>([
  "signed",
  "completed",
  "cancelled",
]);

const SJ_ELIGIBLE_FOR_BAST = new Set<DeliveryStatus>([
  "delivered",
  "partial",
  "completed",
]);

export function assertBastTransition(
  currentStatus: BastStatus,
  nextStatus: BastStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `BAST is already in '${currentStatus}' status.`,
    );
  }
  const allowed = BAST_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition BAST from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

export interface SjItemSourceForBast {
  deliveryOrderItemId: string;
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  quantity: string | number;
}

export interface PoServiceItemSourceForBast {
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  quantity: string | number;
}

export interface ExistingBastItemAllocation {
  bastId: string;
  status: BastStatus;
  deliveryOrderItemId: string | null;
  purchaseOrderItemId: string;
  quantity: string | number;
}

/**
 * Pure calculator for remaining BAST quantities derived from a Surat Jalan.
 * Per Business Rule B-1: BI.quantity <= DOI.quantity - bast_allocated_qty.
 */
export function computeBastAvailabilityFromSuratJalan(
  sjItems: readonly SjItemSourceForBast[],
  existingBastItems: readonly ExistingBastItemAllocation[],
  excludeBastId?: string,
): BastItemAvailability[] {
  const allocatedMap = new Map<string, Decimal>();

  for (const row of existingBastItems) {
    if (excludeBastId && row.bastId === excludeBastId) continue;
    if (!BAST_ALLOCATED_STATUSES.has(row.status)) continue;
    const key = row.deliveryOrderItemId ?? row.purchaseOrderItemId;
    const qty = toDecimal(row.quantity, "bast_allocated_qty");
    allocatedMap.set(key, (allocatedMap.get(key) ?? new Decimal(0)).add(qty));
  }

  return sjItems.map((item) => {
    const sourceQty = roundQty(item.quantity, "sj_source_qty");
    const allocated = roundQty(
      allocatedMap.get(item.deliveryOrderItemId) ?? 0,
      "bast_allocated_qty",
    );
    const rem = sourceQty.sub(allocated);
    return {
      sourceType: "delivery_order_item",
      deliveryOrderItemId: item.deliveryOrderItemId,
      purchaseOrderItemId: item.purchaseOrderItemId,
      lineNo: item.lineNo,
      productId: item.productId,
      skuSnapshot: item.skuSnapshot,
      productNameSnapshot: item.productNameSnapshot,
      unitSnapshot: item.unitSnapshot,
      itemTypeSnapshot: "goods",
      sourceQty: sourceQty.toFixed(4),
      allocatedBastQty: allocated.toFixed(4),
      remainingQty: (rem.gt(0) ? rem : new Decimal(0)).toFixed(4),
    };
  });
}

/**
 * Pure calculator for service-only BAST directly from a PO/SO without Surat Jalan (Rule D-3).
 */
export function computeServiceBastAvailabilityFromPo(
  poItems: readonly PoServiceItemSourceForBast[],
  existingBastItems: readonly ExistingBastItemAllocation[],
  excludeBastId?: string,
): BastItemAvailability[] {
  const allocatedMap = new Map<string, Decimal>();

  for (const row of existingBastItems) {
    if (excludeBastId && row.bastId === excludeBastId) continue;
    if (!BAST_ALLOCATED_STATUSES.has(row.status)) continue;
    if (row.deliveryOrderItemId !== null) continue;
    const qty = toDecimal(row.quantity, "service_bast_qty");
    allocatedMap.set(
      row.purchaseOrderItemId,
      (allocatedMap.get(row.purchaseOrderItemId) ?? new Decimal(0)).add(qty),
    );
  }

  return poItems
    .filter((p) => p.itemTypeSnapshot === "service")
    .map((item) => {
      const sourceQty = roundQty(item.quantity, "po_service_qty");
      const allocated = roundQty(
        allocatedMap.get(item.purchaseOrderItemId) ?? 0,
        "bast_allocated_qty",
      );
      const rem = sourceQty.sub(allocated);
      return {
        sourceType: "purchase_order_item",
        deliveryOrderItemId: null,
        purchaseOrderItemId: item.purchaseOrderItemId,
        lineNo: item.lineNo,
        productId: item.productId,
        skuSnapshot: item.skuSnapshot,
        productNameSnapshot: item.productNameSnapshot,
        unitSnapshot: item.unitSnapshot,
        itemTypeSnapshot: item.itemTypeSnapshot,
        sourceQty: sourceQty.toFixed(4),
        allocatedBastQty: allocated.toFixed(4),
        remainingQty: (rem.gt(0) ? rem : new Decimal(0)).toFixed(4),
      };
    });
}

/**
 * Validates requested BAST line quantities strictly against source SJ / service PO limits.
 */
export function validateBastQuantities(
  requestedLines: readonly {
    deliveryOrderItemId?: string | null;
    purchaseOrderItemId: string;
    quantity: number;
  }[],
  availabilityItems: readonly BastItemAvailability[],
  sourceMode: "surat_jalan" | "service_po",
): { resolvedDeliveryOrderItemId: string | null; purchaseOrderItemId: string; quantity: number }[] {
  const byDoItemId = new Map<string, BastItemAvailability>();
  const byPoItemId = new Map<string, BastItemAvailability>();

  for (const item of availabilityItems) {
    if (item.deliveryOrderItemId) {
      byDoItemId.set(item.deliveryOrderItemId, item);
    }
    byPoItemId.set(item.purchaseOrderItemId, item);
  }

  const seen = new Set<string>();
  const normalized: {
    resolvedDeliveryOrderItemId: string | null;
    purchaseOrderItemId: string;
    quantity: number;
  }[] = [];

  for (const line of requestedLines) {
    const avail =
      sourceMode === "surat_jalan"
        ? (line.deliveryOrderItemId
            ? byDoItemId.get(line.deliveryOrderItemId)
            : byPoItemId.get(line.purchaseOrderItemId))
        : byPoItemId.get(line.purchaseOrderItemId);

    if (!avail) {
      if (sourceMode === "service_po") {
        throw new ValidationError(
          "Item PO non-jasa atau item tidak valid: barang fisik harus melalui Surat Jalan sebelum BAST.",
        );
      }
      throw new NotFoundError(
        "Item BAST tidak ditemukan pada Surat Jalan sumber.",
      );
    }

    const dedupeKey =
      avail.deliveryOrderItemId ?? avail.purchaseOrderItemId;
    if (seen.has(dedupeKey)) {
      throw new ValidationError(
        "Duplicate item line is not allowed on a single BAST.",
      );
    }
    seen.add(dedupeKey);

    const reqQty = roundQty(line.quantity, "bast_quantity");
    if (reqQty.lte(0)) {
      throw new ValidationError(
        `BAST quantity must be greater than zero for SKU ${avail.skuSnapshot}.`,
      );
    }

    const remQty = toDecimal(avail.remainingQty, "remainingQty");
    if (reqQty.gt(remQty)) {
      throw new QuantityExceededError(
        sourceMode === "surat_jalan"
          ? `Quantity BAST melebihi quantity pada Surat Jalan sumber (${avail.skuSnapshot}: diminta ${reqQty.toNumber()}, sisa ${remQty.toNumber()}).`
          : `Quantity BAST jasa melebihi sisa quantity PO (${avail.skuSnapshot}: diminta ${reqQty.toNumber()}, sisa ${remQty.toNumber()}).`,
        {
          sku: avail.skuSnapshot,
          sourceQty: avail.sourceQty,
          allocatedBastQty: avail.allocatedBastQty,
          remainingQty: avail.remainingQty,
          requestedQty: reqQty.toFixed(4),
        },
      );
    }

    normalized.push({
      resolvedDeliveryOrderItemId: avail.deliveryOrderItemId,
      purchaseOrderItemId: avail.purchaseOrderItemId,
      quantity: line.quantity,
    });
  }

  return normalized;
}

interface RawBastRow {
  id: string;
  company_id: string;
  bast_number: string;
  purchase_order_id: string;
  sales_order_id: string | null;
  delivery_order_id: string | null;
  customer_id: string;
  bast_date: string;
  handover_location: string | null;
  receiver_name: string;
  receiver_position: string | null;
  receiver_phone: string | null;
  issuer_name: string | null;
  issuer_position: string | null;
  signature_document_id: string | null;
  attachment_document_id: string | null;
  status: BastStatus;
  signed_at: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface RawBastItemRow {
  id: string;
  company_id: string;
  bast_id: string;
  delivery_order_item_id: string | null;
  purchase_order_item_id: string;
  line_no: number;
  product_id: string | null;
  sku_snapshot: string;
  product_name_snapshot: string;
  unit_snapshot: string;
  quantity: string | number;
  condition_notes: string | null;
}

function mapBastRow(
  row: RawBastRow,
  poMap: Map<string, { po_number: string; external_po_number: string | null }>,
  soMap: Map<string, string>,
  sjMap: Map<string, string>,
  customerMap: Map<string, { company_name: string; customer_code: string }>,
): BastRecord {
  const po = poMap.get(row.purchase_order_id);
  const cust = customerMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    bastNumber: row.bast_number,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    salesOrderId: row.sales_order_id,
    soNumber: row.sales_order_id ? (soMap.get(row.sales_order_id) ?? null) : null,
    deliveryOrderId: row.delivery_order_id,
    sjNumber: row.delivery_order_id
      ? (sjMap.get(row.delivery_order_id) ?? null)
      : null,
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    bastDate: row.bast_date,
    handoverLocation: row.handover_location,
    receiverName: row.receiver_name,
    receiverPosition: row.receiver_position,
    receiverPhone: row.receiver_phone,
    issuerName: row.issuer_name,
    issuerPosition: row.issuer_position,
    signatureDocumentId: row.signature_document_id,
    attachmentDocumentId: row.attachment_document_id,
    status: row.status,
    signedAt: row.signed_at,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBastItemRow(row: RawBastItemRow): BastLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    bastId: row.bast_id,
    deliveryOrderItemId: row.delivery_order_item_id,
    purchaseOrderItemId: row.purchase_order_item_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    unitSnapshot: row.unit_snapshot,
    quantity: toDecimal(row.quantity, "bast_item_qty").toFixed(4),
    conditionNotes: row.condition_notes,
  };
}

async function fetchSjAvailabilityInternal(
  supabase: SupabaseClient,
  companyId: string,
  deliveryOrderId: string,
  excludeBastId?: string,
) {
  const [doiRes, bastsRes] = await Promise.all([
    supabase
      .from("delivery_order_items")
      .select(
        "id, purchase_order_item_id, line_no, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, quantity",
      )
      .eq("company_id", companyId)
      .eq("delivery_order_id", deliveryOrderId)
      .order("line_no", { ascending: true })
      .returns<
        {
          id: string;
          purchase_order_item_id: string;
          line_no: number;
          product_id: string | null;
          sku_snapshot: string;
          product_name_snapshot: string;
          unit_snapshot: string;
          quantity: string | number;
        }[]
      >(),
    supabase
      .from("bast")
      .select("id, status")
      .eq("company_id", companyId)
      .eq("delivery_order_id", deliveryOrderId)
      .neq("status", "cancelled")
      .returns<{ id: string; status: BastStatus }[]>(),
  ]);

  const sjItems = doiRes.data ?? [];
  const activeBasts = bastsRes.data ?? [];
  const statusMap = new Map(activeBasts.map((b) => [b.id, b.status]));

  let existingItems: ExistingBastItemAllocation[] = [];
  if (activeBasts.length > 0) {
    const { data: biRows } = await supabase
      .from("bast_items")
      .select("bast_id, delivery_order_item_id, purchase_order_item_id, quantity")
      .eq("company_id", companyId)
      .in(
        "bast_id",
        activeBasts.map((b) => b.id),
      )
      .returns<
        {
          bast_id: string;
          delivery_order_item_id: string | null;
          purchase_order_item_id: string;
          quantity: string | number;
        }[]
      >();

    existingItems = (biRows ?? []).map((r) => ({
      bastId: r.bast_id,
      status: statusMap.get(r.bast_id) ?? "draft",
      deliveryOrderItemId: r.delivery_order_item_id,
      purchaseOrderItemId: r.purchase_order_item_id,
      quantity: r.quantity,
    }));
  }

  return computeBastAvailabilityFromSuratJalan(
    sjItems.map((i) => ({
      deliveryOrderItemId: i.id,
      purchaseOrderItemId: i.purchase_order_item_id,
      lineNo: i.line_no,
      productId: i.product_id,
      skuSnapshot: i.sku_snapshot,
      productNameSnapshot: i.product_name_snapshot,
      unitSnapshot: i.unit_snapshot,
      quantity: i.quantity,
    })),
    existingItems,
    excludeBastId,
  );
}

async function fetchServicePoAvailabilityInternal(
  supabase: SupabaseClient,
  companyId: string,
  purchaseOrderId: string,
  excludeBastId?: string,
) {
  const [poiRes, bastsRes] = await Promise.all([
    supabase
      .from("purchase_order_items")
      .select(
        "id, line_no, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, item_type_snapshot, quantity",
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
        }[]
      >(),
    supabase
      .from("bast")
      .select("id, status, delivery_order_id")
      .eq("company_id", companyId)
      .eq("purchase_order_id", purchaseOrderId)
      .neq("status", "cancelled")
      .returns<
        { id: string; status: BastStatus; delivery_order_id: string | null }[]
      >(),
  ]);

  const serviceBasts = (bastsRes.data ?? []).filter(
    (b) => b.delivery_order_id === null,
  );
  const statusMap = new Map(serviceBasts.map((b) => [b.id, b.status]));

  let existingItems: ExistingBastItemAllocation[] = [];
  if (serviceBasts.length > 0) {
    const { data: biRows } = await supabase
      .from("bast_items")
      .select("bast_id, delivery_order_item_id, purchase_order_item_id, quantity")
      .eq("company_id", companyId)
      .in(
        "bast_id",
        serviceBasts.map((b) => b.id),
      )
      .returns<
        {
          bast_id: string;
          delivery_order_item_id: string | null;
          purchase_order_item_id: string;
          quantity: string | number;
        }[]
      >();

    existingItems = (biRows ?? []).map((r) => ({
      bastId: r.bast_id,
      status: statusMap.get(r.bast_id) ?? "draft",
      deliveryOrderItemId: r.delivery_order_item_id,
      purchaseOrderItemId: r.purchase_order_item_id,
      quantity: r.quantity,
    }));
  }

  return computeServiceBastAvailabilityFromPo(
    (poiRes.data ?? []).map((i) => ({
      purchaseOrderItemId: i.id,
      lineNo: i.line_no,
      productId: i.product_id,
      skuSnapshot: i.sku_snapshot,
      productNameSnapshot: i.product_name_snapshot,
      unitSnapshot: i.unit_snapshot,
      itemTypeSnapshot: i.item_type_snapshot,
      quantity: i.quantity,
    })),
    existingItems,
    excludeBastId,
  );
}

export async function getBastAvailabilityForSuratJalan(
  supabase: SupabaseClient,
  session: UserSessionContext,
  deliveryOrderId: string,
): Promise<BastItemAvailability[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  return fetchSjAvailabilityInternal(
    supabase,
    session.company.id,
    deliveryOrderId,
  );
}

export async function getServiceBastAvailabilityForPo(
  supabase: SupabaseClient,
  session: UserSessionContext,
  purchaseOrderId: string,
): Promise<BastItemAvailability[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  return fetchServicePoAvailabilityInternal(
    supabase,
    session.company.id,
    purchaseOrderId,
  );
}

export interface ListBastsOptions {
  purchaseOrderId?: string;
  deliveryOrderId?: string;
  status?: BastStatus;
  search?: string;
}

export async function listBasts(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListBastsOptions = {},
): Promise<BastRecord[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);

  let query = supabase
    .from("bast")
    .select("*")
    .eq("company_id", session.company.id)
    .order("bast_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.deliveryOrderId) {
    query = query.eq("delivery_order_id", options.deliveryOrderId);
  }
  if (options.status) {
    query = query.eq("status", options.status);
  }

  const { data: rows, error } = await query.returns<RawBastRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load BAST records: ${error.message}`,
      "BAST_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const poIds = Array.from(new Set(list.map((b) => b.purchase_order_id)));
  const soIds = Array.from(
    new Set(list.map((b) => b.sales_order_id).filter(Boolean) as string[]),
  );
  const sjIds = Array.from(
    new Set(list.map((b) => b.delivery_order_id).filter(Boolean) as string[]),
  );
  const custIds = Array.from(new Set(list.map((b) => b.customer_id)));

  const [posRes, sosRes, sjsRes, custsRes] = await Promise.all([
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
    sjIds.length > 0
      ? supabase
          .from("delivery_orders")
          .select("id, sj_number")
          .eq("company_id", session.company.id)
          .in("id", sjIds)
          .returns<{ id: string; sj_number: string }[]>()
      : Promise.resolve({ data: [] as { id: string; sj_number: string }[] }),
    supabase
      .from("customers")
      .select("id, company_name, customer_code")
      .eq("company_id", session.company.id)
      .in("id", custIds)
      .returns<{ id: string; company_name: string; customer_code: string }[]>(),
  ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p]));
  const soMap = new Map((sosRes.data ?? []).map((s) => [s.id, s.so_number]));
  const sjMap = new Map((sjsRes.data ?? []).map((s) => [s.id, s.sj_number]));
  const custMap = new Map((custsRes.data ?? []).map((c) => [c.id, c]));

  let mapped = list.map((row) =>
    mapBastRow(row, poMap, soMap, sjMap, custMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (b) =>
        b.bastNumber.toLowerCase().includes(search) ||
        b.poNumber.toLowerCase().includes(search) ||
        (b.sjNumber ?? "").toLowerCase().includes(search) ||
        b.customerName.toLowerCase().includes(search) ||
        b.receiverName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getBastDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  bastId: string,
): Promise<BastDetailData> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  const { data: row, error } = await supabase
    .from("bast")
    .select("*")
    .eq("id", bastId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawBastRow>();

  if (error || !row) {
    throw new NotFoundError("BAST not found.");
  }

  const [itemsRes, poRes, soRes, sjRes, custRes, docsRes, drRes] =
    await Promise.all([
      supabase
        .from("bast_items")
        .select("*")
        .eq("bast_id", row.id)
        .eq("company_id", session.company.id)
        .order("line_no", { ascending: true })
        .returns<RawBastItemRow[]>(),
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
      row.delivery_order_id
        ? supabase
            .from("delivery_orders")
            .select("id, sj_number")
            .eq("id", row.delivery_order_id)
            .eq("company_id", session.company.id)
            .maybeSingle<{ id: string; sj_number: string }>()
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
      supabase
        .from("documents")
        .select("*")
        .eq("company_id", session.company.id)
        .eq("reference_type", "bast")
        .eq("reference_id", row.id)
        .eq("is_archived", false)
        .order("uploaded_at", { ascending: false })
        .returns<Parameters<typeof mapDocumentRow>[0][]>(),
      supabase
        .from("delivery_receipts")
        .select(
          "id, company_id, receipt_number, receipt_kind, purchase_order_id, delivery_order_id, bast_id, invoice_id, customer_id, received_date, receiver_name, receiver_position, document_id, notes, status, cancelled_at, cancellation_reason, created_at, updated_at",
        )
        .eq("company_id", session.company.id)
        .eq("bast_id", row.id)
        .order("received_date", { ascending: false }),
    ]);

  const poMap = new Map(poRes.data ? [[poRes.data.id, poRes.data]] : []);
  const soMap = new Map(
    soRes.data ? [[soRes.data.id, soRes.data.so_number]] : [],
  );
  const sjMap = new Map(
    sjRes.data ? [[sjRes.data.id, sjRes.data.sj_number]] : [],
  );
  const custMap = new Map(custRes.data ? [[custRes.data.id, custRes.data]] : []);

  const mappedDocs: StoredDocumentMetadata[] = (docsRes.data ?? []).map(
    mapDocumentRow,
  );
  const docById = new Map(mappedDocs.map((d) => [d.id, d]));

  const signatureDocument = row.signature_document_id
    ? (docById.get(row.signature_document_id) ?? null)
    : null;
  const attachmentDocument = row.attachment_document_id
    ? (docById.get(row.attachment_document_id) ?? null)
    : null;

  const attachments = mappedDocs.filter(
    (d) =>
      d.id !== row.signature_document_id &&
      d.id !== row.attachment_document_id,
  );

  const bast = mapBastRow(row, poMap, soMap, sjMap, custMap);

  const linkedDeliveryReceipts: DeliveryReceiptRecord[] = (
    (drRes.data ?? []) as {
      id: string;
      company_id: string;
      receipt_number: string;
      receipt_kind: "goods" | "document";
      purchase_order_id: string;
      delivery_order_id: string | null;
      bast_id: string | null;
      invoice_id: string | null;
      customer_id: string;
      received_date: string;
      receiver_name: string;
      receiver_position: string | null;
      document_id: string | null;
      notes: string | null;
      status: "draft" | "confirmed" | "cancelled";
      cancelled_at: string | null;
      cancellation_reason: string | null;
      created_at: string;
      updated_at: string;
    }[]
  ).map((dr) => ({
    id: dr.id,
    companyId: dr.company_id,
    receiptNumber: dr.receipt_number,
    receiptKind: dr.receipt_kind,
    purchaseOrderId: dr.purchase_order_id,
    poNumber: bast.poNumber,
    externalPoNumber: bast.externalPoNumber,
    deliveryOrderId: dr.delivery_order_id,
    sjNumber: bast.sjNumber,
    bastId: dr.bast_id,
    bastNumber: bast.bastNumber,
    invoiceId: showPricing ? dr.invoice_id : null,
    invoiceNumber: null,
    customerId: dr.customer_id,
    customerName: bast.customerName,
    customerCode: bast.customerCode,
    receivedDate: dr.received_date,
    receiverName: dr.receiver_name,
    receiverPosition: dr.receiver_position,
    documentId: dr.document_id,
    notes: dr.notes,
    status: dr.status,
    cancelledAt: dr.cancelled_at,
    cancellationReason: dr.cancellation_reason,
    createdAt: dr.created_at,
    updatedAt: dr.updated_at,
  }));

  return {
    bast,
    items: (itemsRes.data ?? []).map(mapBastItemRow),
    signatureDocument,
    attachmentDocument,
    attachments,
    linkedDeliveryReceipts,
  };
}

/**
 * Creates BAST either from a dispatched Surat Jalan (`deliveryOrderId` set)
 * or directly for pure-service items from PO/SO (`deliveryOrderId` null).
 */
export async function createBast(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<BastRecord> {
  assertPermission(session, "bast.manage");
  const parsed = bastCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid BAST input.",
    );
  }
  const input = parsed.data;

  let poId: string;
  let poNumber: string;
  let externalPoNumber: string | null;
  let salesOrderId: string | null = input.salesOrderId;
  let soNumber: string | null = null;
  const deliveryOrderId: string | null = input.deliveryOrderId;
  let sjNumber: string | null = null;
  let customerId: string;
  let defaultLocation: string | null = input.handoverLocation;

  let availabilityItems: BastItemAvailability[];
  let sourceMode: "surat_jalan" | "service_po";

  if (deliveryOrderId) {
    sourceMode = "surat_jalan";
    const { data: sj, error: sjErr } = await supabase
      .from("delivery_orders")
      .select(
        "id, sj_number, purchase_order_id, sales_order_id, customer_id, shipping_address, status",
      )
      .eq("id", deliveryOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        sj_number: string;
        purchase_order_id: string;
        sales_order_id: string | null;
        customer_id: string;
        shipping_address: string;
        status: DeliveryStatus;
      }>();

    if (sjErr || !sj) {
      throw new NotFoundError("Source Surat Jalan not found.");
    }
    if (!SJ_ELIGIBLE_FOR_BAST.has(sj.status)) {
      throw new DocumentStateError(
        `Cannot create BAST for Surat Jalan ${sj.sj_number} with status '${sj.status}'. Dispatch the Surat Jalan first.`,
      );
    }

    const { data: po } = await supabase
      .from("purchase_orders")
      .select("id, po_number, external_po_number, status")
      .eq("id", sj.purchase_order_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        po_number: string;
        external_po_number: string | null;
        status: PoStatus;
      }>();

    if (!po || po.status === "cancelled") {
      throw new DocumentStateError("Parent Customer PO is missing or cancelled.");
    }

    poId = po.id;
    poNumber = po.po_number;
    externalPoNumber = po.external_po_number;
    salesOrderId = salesOrderId ?? sj.sales_order_id;
    sjNumber = sj.sj_number;
    customerId = sj.customer_id;
    defaultLocation = defaultLocation ?? sj.shipping_address;

    availabilityItems = await fetchSjAvailabilityInternal(
      supabase,
      session.company.id,
      sj.id,
    );
  } else {
    sourceMode = "service_po";
    if (!input.purchaseOrderId) {
      throw new ValidationError(
        "Select a Surat Jalan or a Customer PO for service BAST.",
      );
    }

    const { data: po } = await supabase
      .from("purchase_orders")
      .select(
        "id, po_number, external_po_number, customer_id, shipping_address, status",
      )
      .eq("id", input.purchaseOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        po_number: string;
        external_po_number: string | null;
        customer_id: string;
        shipping_address: string;
        status: PoStatus;
      }>();

    if (!po) {
      throw new NotFoundError("Customer PO not found.");
    }
    if (
      po.status !== "verified" &&
      po.status !== "processing" &&
      po.status !== "partial"
    ) {
      throw new DocumentStateError(
        `Cannot create service BAST for Customer PO ${po.po_number} with status '${po.status}'.`,
      );
    }

    if (salesOrderId) {
      const { data: so } = await supabase
        .from("sales_orders")
        .select("id, so_number, purchase_order_id, status")
        .eq("id", salesOrderId)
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
          `Sales Order ${so.so_number} must be confirmed before creating BAST.`,
        );
      }
      soNumber = so.so_number;
    }

    poId = po.id;
    poNumber = po.po_number;
    externalPoNumber = po.external_po_number;
    customerId = po.customer_id;
    defaultLocation = defaultLocation ?? po.shipping_address;

    availabilityItems = await fetchServicePoAvailabilityInternal(
      supabase,
      session.company.id,
      po.id,
    );
  }

  const normalizedLines = validateBastQuantities(
    input.items,
    availabilityItems,
    sourceMode,
  );

  const availByPoOrDoItem = new Map<string, BastItemAvailability>();
  for (const avail of availabilityItems) {
    availByPoOrDoItem.set(
      avail.deliveryOrderItemId ?? avail.purchaseOrderItemId,
      avail,
    );
  }

  const bastNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "BAST",
    input.bastDate,
  );

  const { data: createdHeader, error: headerErr } = await supabase
    .from("bast")
    .insert({
      company_id: session.company.id,
      bast_number: bastNumber,
      purchase_order_id: poId,
      sales_order_id: salesOrderId,
      delivery_order_id: deliveryOrderId,
      customer_id: customerId,
      bast_date: input.bastDate,
      handover_location: defaultLocation,
      receiver_name: input.receiverName,
      receiver_position: input.receiverPosition,
      receiver_phone: input.receiverPhone,
      issuer_name: input.issuerName ?? session.user.fullName,
      issuer_position: input.issuerPosition,
      status: "draft",
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawBastRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create BAST: ${headerErr?.message ?? "unknown"}`,
      "BAST_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase.from("bast_items").insert(
    normalizedLines.map((line, idx) => {
      const avail = availByPoOrDoItem.get(
        line.resolvedDeliveryOrderItemId ?? line.purchaseOrderItemId,
      )!;
      return {
        company_id: session.company.id,
        bast_id: createdHeader.id,
        delivery_order_item_id: line.resolvedDeliveryOrderItemId,
        purchase_order_item_id: line.purchaseOrderItemId,
        line_no: idx + 1,
        product_id: avail.productId,
        sku_snapshot: avail.skuSnapshot,
        product_name_snapshot: avail.productNameSnapshot,
        unit_snapshot: avail.unitSnapshot,
        quantity: roundQty(line.quantity, "bast_quantity").toFixed(4),
        condition_notes:
          input.items[idx]?.conditionNotes ?? null,
      };
    }),
  );

  if (itemsErr) {
    throw new DomainError(
      `BAST saved, but failed to insert items: ${itemsErr.message}`,
      "BAST_ITEMS_CREATE_FAILED",
      500,
    );
  }

  let finalHeader = createdHeader;
  if (input.initialStatus !== "draft") {
    const { data: finalized, error: finErr } = await supabase
      .from("bast")
      .update({
        status: input.initialStatus,
        updated_by: session.user.id,
      })
      .eq("id", createdHeader.id)
      .eq("company_id", session.company.id)
      .select("*")
      .single<RawBastRow>();

    if (finErr || !finalized) {
      throw new DomainError(
        `BAST items saved, but failed to finalize status: ${finErr?.message ?? "unknown"}`,
        "BAST_FINALIZE_FAILED",
        500,
      );
    }
    finalHeader = finalized;
  }

  await recordAuditLog(supabase, session, {
    entityType: "bast",
    entityId: finalHeader.id,
    entityNumber: finalHeader.bast_number,
    purchaseOrderId: poId,
    action: "bast.created",
    newValues: {
      bastNumber: finalHeader.bast_number,
      status: finalHeader.status,
      deliveryOrderId,
      receiverName: finalHeader.receiver_name,
      itemCount: normalizedLines.length,
    },
  });

  return mapBastRow(
    finalHeader,
    new Map([[poId, { po_number: poNumber, external_po_number: externalPoNumber }]]),
    soNumber && salesOrderId ? new Map([[salesOrderId, soNumber]]) : new Map(),
    sjNumber && deliveryOrderId ? new Map([[deliveryOrderId, sjNumber]]) : new Map(),
    new Map(),
  );
}

/**
 * Updates BAST handover metadata only while status is `draft` or `issued`.
 * Once `signed` or `completed`, the BAST is strictly immutable.
 */
export async function updateBastMetadata(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<BastRecord> {
  assertPermission(session, "bast.manage");
  const parsed = bastUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid BAST update input.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("bast")
    .select("*")
    .eq("id", input.bastId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawBastRow>();

  if (findErr || !existing) {
    throw new NotFoundError("BAST not found.");
  }

  if (BAST_FINAL_LOCKED_STATUSES.has(existing.status)) {
    throw new ImmutableDocumentError(
      `BAST ${existing.bast_number} is locked in '${existing.status}' status and cannot be modified.`,
    );
  }

  const { data: updated, error: updErr } = await supabase
    .from("bast")
    .update({
      bast_date: input.bastDate,
      handover_location: input.handoverLocation,
      receiver_name: input.receiverName,
      receiver_position: input.receiverPosition,
      receiver_phone: input.receiverPhone,
      issuer_name: input.issuerName,
      issuer_position: input.issuerPosition,
      notes: input.notes,
      updated_by: session.user.id,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawBastRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update BAST metadata: ${updErr?.message ?? "unknown"}`,
      "BAST_UPDATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "bast",
    entityId: updated.id,
    entityNumber: updated.bast_number,
    purchaseOrderId: updated.purchase_order_id,
    action: "bast.updated",
    oldValues: {
      receiverName: existing.receiver_name,
      bastDate: existing.bast_date,
      handoverLocation: existing.handover_location,
    },
    newValues: {
      receiverName: updated.receiver_name,
      bastDate: updated.bast_date,
      handoverLocation: updated.handover_location,
    },
  });

  return mapBastRow(updated, new Map(), new Map(), new Map(), new Map());
}

/**
 * Attaches signature proof (PNG/scan) or scanned BAST document before locking as signed.
 */
export async function attachBastDocument(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  bastId: string,
  kind: "signature" | "attachment",
  file: {
    fileName: string;
    mimeType: string;
    fileBytes: Uint8Array;
    notes?: string | null;
  },
): Promise<StoredDocumentMetadata> {
  assertPermission(session, "bast.manage");

  const { data: existing, error: findErr } = await supabase
    .from("bast")
    .select("id, bast_number, purchase_order_id, status")
    .eq("id", bastId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      bast_number: string;
      purchase_order_id: string;
      status: BastStatus;
    }>();

  if (findErr || !existing) {
    throw new NotFoundError("BAST not found.");
  }

  if (BAST_FINAL_LOCKED_STATUSES.has(existing.status)) {
    throw new ImmutableDocumentError(
      `BAST ${existing.bast_number} is '${existing.status}' and locked against document modifications.`,
    );
  }

  const uploaded = await uploadDocumentRecord(
    supabase,
    adminStorageClient,
    session,
    {
      documentType: "bast",
      referenceType: "bast",
      referenceId: existing.id,
      purchaseOrderId: existing.purchase_order_id,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileBytes: file.fileBytes,
      notes:
        file.notes ??
        (kind === "signature"
          ? "BAST Receiver Signature"
          : "BAST Signed Handover Attachment"),
    },
  );

  const columnPatch =
    kind === "signature"
      ? { signature_document_id: uploaded.id }
      : { attachment_document_id: uploaded.id };

  const { error: updErr } = await supabase
    .from("bast")
    .update({
      ...columnPatch,
      updated_by: session.user.id,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id);

  if (updErr) {
    throw new DomainError(
      `Uploaded file, but failed to link to BAST: ${updErr.message}`,
      "BAST_DOC_LINK_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "bast",
    entityId: existing.id,
    entityNumber: existing.bast_number,
    purchaseOrderId: existing.purchase_order_id,
    action: kind === "signature" ? "bast.signature_attached" : "bast.attachment_uploaded",
    newValues: { documentId: uploaded.id, fileName: uploaded.fileName },
  });

  return uploaded;
}

export async function transitionBastStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<BastRecord> {
  const parsed = bastStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid BAST status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("bast")
    .select("*")
    .eq("id", input.bastId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawBastRow>();

  if (findErr || !existing) {
    throw new NotFoundError("BAST not found.");
  }

  assertBastTransition(existing.status, input.nextStatus);

  if (input.nextStatus === "cancelled" && existing.status === "issued") {
    assertPermission(session, "document.cancel_final");
  } else {
    assertPermission(session, "bast.manage");
  }

  // Re-validate quantities atomically when issuing from draft
  if (existing.status === "draft" && input.nextStatus === "issued") {
    const [{ data: bastItems }, availabilityItems] = await Promise.all([
      supabase
        .from("bast_items")
        .select("delivery_order_item_id, purchase_order_item_id, quantity")
        .eq("bast_id", existing.id)
        .eq("company_id", session.company.id)
        .returns<
          {
            delivery_order_item_id: string | null;
            purchase_order_item_id: string;
            quantity: string | number;
          }[]
        >(),
      existing.delivery_order_id
        ? fetchSjAvailabilityInternal(
            supabase,
            session.company.id,
            existing.delivery_order_id,
            existing.id,
          )
        : fetchServicePoAvailabilityInternal(
            supabase,
            session.company.id,
            existing.purchase_order_id,
            existing.id,
          ),
    ]);

    validateBastQuantities(
      (bastItems ?? []).map((i) => ({
        deliveryOrderItemId: i.delivery_order_item_id,
        purchaseOrderItemId: i.purchase_order_item_id,
        quantity: Number(i.quantity),
      })),
      availabilityItems,
      existing.delivery_order_id ? "surat_jalan" : "service_po",
    );
  }

  // Enforce Business Rule 2.6: signed/completed requires receiver, date, and signature/attachment
  if (input.nextStatus === "signed" || input.nextStatus === "completed") {
    if (!existing.receiver_name || existing.receiver_name.trim().length < 2) {
      throw new ValidationError(
        "Receiver name is required before marking BAST as signed.",
      );
    }
    if (!existing.bast_date) {
      throw new ValidationError(
        "Handover date is required before marking BAST as signed.",
      );
    }
    if (!existing.signature_document_id && !existing.attachment_document_id) {
      throw new ValidationError(
        "Upload a receiver signature or signed BAST attachment before marking BAST as signed.",
      );
    }
  }

  if (input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }

    const { count: drCount } = await supabase
      .from("delivery_receipts")
      .select("id", { count: "exact", head: true })
      .eq("company_id", session.company.id)
      .eq("bast_id", existing.id)
      .neq("status", "cancelled");

    if ((drCount ?? 0) > 0) {
      throw new DocumentStateError(
        "Cannot cancel BAST while active Delivery Receipts reference it.",
      );
    }
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };

  if (input.nextStatus === "signed") {
    patch.signed_at = existing.signed_at ?? nowIso;
  } else if (input.nextStatus === "cancelled") {
    patch.cancelled_at = nowIso;
    patch.cancelled_by = session.user.id;
    patch.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("bast")
    .update(patch)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawBastRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update BAST status: ${updErr?.message ?? "unknown"}`,
      "BAST_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "bast",
    entityId: updated.id,
    entityNumber: updated.bast_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `bast.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapBastRow(updated, new Map(), new Map(), new Map(), new Map());
}

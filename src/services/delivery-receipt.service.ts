import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertPermission,
  assertRole,
  canViewPricing,
} from "@/lib/auth/permissions";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  deliveryReceiptCreateSchema,
  deliveryReceiptStatusTransitionSchema,
} from "@/lib/validators/bast";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import { mapDocumentRow, uploadDocumentRecord } from "@/services/storage.service";
import type {
  BastStatus,
  DeliveryReceiptKind,
  DeliveryReceiptRecord,
  DeliveryReceiptStatus,
  DeliveryStatus,
  PoStatus,
  StoredDocumentMetadata,
  UserSessionContext,
} from "@/types/domain";

const DR_ALLOWED_TRANSITIONS: Record<
  DeliveryReceiptStatus,
  readonly DeliveryReceiptStatus[]
> = {
  draft: ["confirmed", "cancelled"],
  confirmed: ["cancelled"],
  cancelled: [],
};

export function assertDeliveryReceiptTransition(
  currentStatus: DeliveryReceiptStatus,
  nextStatus: DeliveryReceiptStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Delivery Receipt is already in '${currentStatus}' status.`,
    );
  }
  const allowed = DR_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Delivery Receipt from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

interface RawDeliveryReceiptRow {
  id: string;
  company_id: string;
  receipt_number: string;
  receipt_kind: DeliveryReceiptKind;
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
  status: DeliveryReceiptStatus;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

function mapReceiptRow(
  row: RawDeliveryReceiptRow,
  showPricing: boolean,
  poMap: Map<string, { po_number: string; external_po_number: string | null }>,
  sjMap: Map<string, string>,
  bastMap: Map<string, string>,
  invoiceMap: Map<string, string>,
  customerMap: Map<string, { company_name: string; customer_code: string }>,
  docMap: Map<string, StoredDocumentMetadata>,
): DeliveryReceiptRecord {
  const po = poMap.get(row.purchase_order_id);
  const cust = customerMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    receiptNumber: row.receipt_number,
    receiptKind: row.receipt_kind,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    deliveryOrderId: row.delivery_order_id,
    sjNumber: row.delivery_order_id
      ? (sjMap.get(row.delivery_order_id) ?? null)
      : null,
    bastId: row.bast_id,
    bastNumber: row.bast_id ? (bastMap.get(row.bast_id) ?? null) : null,
    invoiceId: showPricing ? row.invoice_id : null,
    invoiceNumber:
      showPricing && row.invoice_id
        ? (invoiceMap.get(row.invoice_id) ?? null)
        : null,
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    receivedDate: row.received_date,
    receiverName: row.receiver_name,
    receiverPosition: row.receiver_position,
    documentId: row.document_id,
    document: row.document_id ? (docMap.get(row.document_id) ?? null) : null,
    notes: row.notes,
    status: row.status,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ListDeliveryReceiptsOptions {
  purchaseOrderId?: string;
  receiptKind?: DeliveryReceiptKind;
  status?: DeliveryReceiptStatus;
  search?: string;
}

export async function listDeliveryReceipts(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListDeliveryReceiptsOptions = {},
): Promise<DeliveryReceiptRecord[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  let query = supabase
    .from("delivery_receipts")
    .select("*")
    .eq("company_id", session.company.id)
    .order("received_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.receiptKind) {
    query = query.eq("receipt_kind", options.receiptKind);
  }
  if (options.status) {
    query = query.eq("status", options.status);
  }

  const { data: rows, error } = await query.returns<RawDeliveryReceiptRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load Delivery Receipts: ${error.message}`,
      "DELIVERY_RECEIPT_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const poIds = Array.from(new Set(list.map((r) => r.purchase_order_id)));
  const sjIds = Array.from(
    new Set(list.map((r) => r.delivery_order_id).filter(Boolean) as string[]),
  );
  const bastIds = Array.from(
    new Set(list.map((r) => r.bast_id).filter(Boolean) as string[]),
  );
  const invIds = showPricing
    ? Array.from(
        new Set(list.map((r) => r.invoice_id).filter(Boolean) as string[]),
      )
    : [];
  const custIds = Array.from(new Set(list.map((r) => r.customer_id)));
  const docIds = Array.from(
    new Set(list.map((r) => r.document_id).filter(Boolean) as string[]),
  );

  const [posRes, sjsRes, bastsRes, invsRes, custsRes, docsRes] =
    await Promise.all([
      supabase
        .from("purchase_orders")
        .select("id, po_number, external_po_number")
        .eq("company_id", session.company.id)
        .in("id", poIds)
        .returns<
          { id: string; po_number: string; external_po_number: string | null }[]
        >(),
      sjIds.length > 0
        ? supabase
            .from("delivery_orders")
            .select("id, sj_number")
            .eq("company_id", session.company.id)
            .in("id", sjIds)
            .returns<{ id: string; sj_number: string }[]>()
        : Promise.resolve({ data: [] as { id: string; sj_number: string }[] }),
      bastIds.length > 0
        ? supabase
            .from("bast")
            .select("id, bast_number")
            .eq("company_id", session.company.id)
            .in("id", bastIds)
            .returns<{ id: string; bast_number: string }[]>()
        : Promise.resolve({ data: [] as { id: string; bast_number: string }[] }),
      invIds.length > 0
        ? supabase
            .from("invoices")
            .select("id, invoice_number")
            .eq("company_id", session.company.id)
            .in("id", invIds)
            .returns<{ id: string; invoice_number: string }[]>()
        : Promise.resolve({
            data: [] as { id: string; invoice_number: string }[],
          }),
      supabase
        .from("customers")
        .select("id, company_name, customer_code")
        .eq("company_id", session.company.id)
        .in("id", custIds)
        .returns<{ id: string; company_name: string; customer_code: string }[]>(),
      docIds.length > 0
        ? supabase
            .from("documents")
            .select("*")
            .eq("company_id", session.company.id)
            .in("id", docIds)
            .eq("is_archived", false)
            .returns<Parameters<typeof mapDocumentRow>[0][]>()
        : Promise.resolve({
            data: [] as Parameters<typeof mapDocumentRow>[0][],
          }),
    ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p]));
  const sjMap = new Map((sjsRes.data ?? []).map((s) => [s.id, s.sj_number]));
  const bastMap = new Map(
    (bastsRes.data ?? []).map((b) => [b.id, b.bast_number]),
  );
  const invMap = new Map(
    (invsRes.data ?? []).map((i) => [i.id, i.invoice_number]),
  );
  const custMap = new Map((custsRes.data ?? []).map((c) => [c.id, c]));
  const docMap = new Map(
    (docsRes.data ?? []).map((d) => {
      const mapped = mapDocumentRow(d);
      return [mapped.id, mapped];
    }),
  );

  let mapped = list.map((row) =>
    mapReceiptRow(
      row,
      showPricing,
      poMap,
      sjMap,
      bastMap,
      invMap,
      custMap,
      docMap,
    ),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (r) =>
        r.receiptNumber.toLowerCase().includes(search) ||
        r.poNumber.toLowerCase().includes(search) ||
        (r.sjNumber ?? "").toLowerCase().includes(search) ||
        (r.bastNumber ?? "").toLowerCase().includes(search) ||
        r.customerName.toLowerCase().includes(search) ||
        r.receiverName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function createDeliveryReceipt(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<DeliveryReceiptRecord> {
  assertPermission(session, "delivery_receipt.manage");
  const parsed = deliveryReceiptCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Delivery Receipt input.",
    );
  }
  const input = parsed.data;
  const showPricing = canViewPricing(session.user.role);

  const { data: po, error: poErr } = await supabase
    .from("purchase_orders")
    .select("id, po_number, external_po_number, customer_id, status")
    .eq("id", input.purchaseOrderId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      po_number: string;
      external_po_number: string | null;
      customer_id: string;
      status: PoStatus;
    }>();

  if (poErr || !po) {
    throw new NotFoundError("Customer PO not found.");
  }
  if (po.status === "cancelled" || po.status === "received") {
    throw new DocumentStateError(
      `Cannot record Delivery Receipt for Customer PO ${po.po_number} with status '${po.status}'.`,
    );
  }

  let sjNumber: string | null = null;
  if (input.deliveryOrderId) {
    const { data: sj } = await supabase
      .from("delivery_orders")
      .select("id, sj_number, purchase_order_id, status")
      .eq("id", input.deliveryOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        sj_number: string;
        purchase_order_id: string;
        status: DeliveryStatus;
      }>();
    if (!sj || sj.purchase_order_id !== po.id) {
      throw new ValidationError(
        "Selected Surat Jalan does not belong to this Customer PO.",
      );
    }
    if (sj.status === "cancelled") {
      throw new DocumentStateError("Cannot reference a cancelled Surat Jalan.");
    }
    sjNumber = sj.sj_number;
  }

  let bastNumber: string | null = null;
  if (input.bastId) {
    const { data: bast } = await supabase
      .from("bast")
      .select("id, bast_number, purchase_order_id, status")
      .eq("id", input.bastId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        bast_number: string;
        purchase_order_id: string;
        status: BastStatus;
      }>();
    if (!bast || bast.purchase_order_id !== po.id) {
      throw new ValidationError(
        "Selected BAST does not belong to this Customer PO.",
      );
    }
    if (bast.status === "cancelled") {
      throw new DocumentStateError("Cannot reference a cancelled BAST.");
    }
    bastNumber = bast.bast_number;
  }

  if (input.invoiceId && !showPricing) {
    throw new ValidationError(
      "Warehouse accounts cannot link Invoice financial records to Delivery Receipts.",
    );
  }

  const receiptNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "DR",
    input.receivedDate,
  );

  const { data: created, error: insErr } = await supabase
    .from("delivery_receipts")
    .insert({
      company_id: session.company.id,
      receipt_number: receiptNumber,
      receipt_kind: input.receiptKind,
      purchase_order_id: po.id,
      delivery_order_id: input.deliveryOrderId,
      bast_id: input.bastId,
      invoice_id: showPricing ? input.invoiceId : null,
      customer_id: po.customer_id,
      received_date: input.receivedDate,
      receiver_name: input.receiverName,
      receiver_position: input.receiverPosition,
      notes: input.notes,
      status: input.initialStatus,
      created_by: session.user.id,
    })
    .select("*")
    .single<RawDeliveryReceiptRow>();

  if (insErr || !created) {
    throw new DomainError(
      `Failed to create Delivery Receipt: ${insErr?.message ?? "unknown"}`,
      "DELIVERY_RECEIPT_CREATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "delivery_receipt",
    entityId: created.id,
    entityNumber: created.receipt_number,
    purchaseOrderId: po.id,
    action: "delivery_receipt.created",
    newValues: {
      receiptNumber: created.receipt_number,
      receiptKind: created.receipt_kind,
      status: created.status,
      receiverName: created.receiver_name,
    },
  });

  return mapReceiptRow(
    created,
    showPricing,
    new Map([
      [
        po.id,
        { po_number: po.po_number, external_po_number: po.external_po_number },
      ],
    ]),
    sjNumber && input.deliveryOrderId
      ? new Map([[input.deliveryOrderId, sjNumber]])
      : new Map(),
    bastNumber && input.bastId
      ? new Map([[input.bastId, bastNumber]])
      : new Map(),
    new Map(),
    new Map(),
    new Map(),
  );
}

export async function attachDeliveryReceiptDocument(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  receiptId: string,
  file: {
    fileName: string;
    mimeType: string;
    fileBytes: Uint8Array;
    notes?: string | null;
  },
): Promise<StoredDocumentMetadata> {
  assertPermission(session, "delivery_receipt.manage");

  const { data: existing, error: findErr } = await supabase
    .from("delivery_receipts")
    .select("id, receipt_number, purchase_order_id, status")
    .eq("id", receiptId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      receipt_number: string;
      purchase_order_id: string;
      status: DeliveryReceiptStatus;
    }>();

  if (findErr || !existing) {
    throw new NotFoundError("Delivery Receipt not found.");
  }

  if (existing.status === "cancelled") {
    throw new DocumentStateError(
      "Cannot upload evidence to a cancelled Delivery Receipt.",
    );
  }

  const uploaded = await uploadDocumentRecord(
    supabase,
    adminStorageClient,
    session,
    {
      documentType: "delivery_receipt",
      referenceType: "delivery_receipt",
      referenceId: existing.id,
      purchaseOrderId: existing.purchase_order_id,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileBytes: file.fileBytes,
      notes: file.notes ?? `Tanda Terima Proof (${existing.receipt_number})`,
    },
  );

  const { error: updErr } = await supabase
    .from("delivery_receipts")
    .update({ document_id: uploaded.id })
    .eq("id", existing.id)
    .eq("company_id", session.company.id);

  if (updErr) {
    throw new DomainError(
      `Uploaded file, but failed to link Delivery Receipt: ${updErr.message}`,
      "DR_DOC_LINK_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "delivery_receipt",
    entityId: existing.id,
    entityNumber: existing.receipt_number,
    purchaseOrderId: existing.purchase_order_id,
    action: "delivery_receipt.document_uploaded",
    newValues: { documentId: uploaded.id, fileName: uploaded.fileName },
  });

  return uploaded;
}

export async function transitionDeliveryReceiptStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<DeliveryReceiptRecord> {
  const parsed = deliveryReceiptStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ??
        "Invalid Delivery Receipt status transition.",
    );
  }
  const input = parsed.data;
  const showPricing = canViewPricing(session.user.role);

  const { data: existing, error: findErr } = await supabase
    .from("delivery_receipts")
    .select("*")
    .eq("id", input.deliveryReceiptId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawDeliveryReceiptRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Delivery Receipt not found.");
  }

  assertDeliveryReceiptTransition(existing.status, input.nextStatus);

  if (input.nextStatus === "cancelled" && existing.status === "confirmed") {
    assertPermission(session, "document.cancel_final");
  } else {
    assertPermission(session, "delivery_receipt.manage");
  }

  if (input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }
  }

  const patch: Record<string, unknown> = { status: input.nextStatus };
  if (input.nextStatus === "cancelled") {
    patch.cancelled_at = new Date().toISOString();
    patch.cancelled_by = session.user.id;
    patch.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("delivery_receipts")
    .update(patch)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawDeliveryReceiptRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Delivery Receipt status: ${updErr?.message ?? "unknown"}`,
      "DR_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "delivery_receipt",
    entityId: updated.id,
    entityNumber: updated.receipt_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `delivery_receipt.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapReceiptRow(
    updated,
    showPricing,
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
  );
}

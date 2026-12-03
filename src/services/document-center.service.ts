import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertRole, canViewPricing } from "@/lib/auth/permissions";
import {
  DomainError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  archiveDocumentRecord,
  mapDocumentRow,
  uploadDocumentRecord,
} from "@/services/storage.service";
import type {
  DocumentCategory,
  DocumentCenterItem,
  UserSessionContext,
} from "@/types/domain";

const WAREHOUSE_HIDDEN_CATEGORIES = new Set<DocumentCategory>([
  "quotation",
  "customer_po",
  "proforma_invoice",
  "invoice",
  "faktur_pajak",
  "payment_proof",
  "kwitansi",
  "credit_note",
  "debit_note",
]);

export interface ListDocumentCenterFilters {
  documentType?: DocumentCategory;
  purchaseOrderId?: string;
  customerId?: string;
  uploadedBy?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
}

export async function listDocumentCenterItems(
  supabase: SupabaseClient,
  session: UserSessionContext,
  filters: ListDocumentCenterFilters = {},
): Promise<DocumentCenterItem[]> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const showPricing = canViewPricing(session.user.role);

  if (
    !showPricing &&
    filters.documentType &&
    WAREHOUSE_HIDDEN_CATEGORIES.has(filters.documentType)
  ) {
    return [];
  }

  let query = supabase
    .from("documents")
    .select("*")
    .eq("company_id", session.company.id)
    .eq("is_archived", false);

  if (filters.documentType) {
    query = query.eq("document_type", filters.documentType);
  }
  if (filters.purchaseOrderId) {
    query = query.eq("purchase_order_id", filters.purchaseOrderId);
  }
  if (filters.uploadedBy) {
    query = query.eq("uploaded_by", filters.uploadedBy);
  }
  if (filters.dateFrom) {
    query = query.gte("uploaded_at", `${filters.dateFrom}T00:00:00.000Z`);
  }
  if (filters.dateTo) {
    query = query.lte("uploaded_at", `${filters.dateTo}T23:59:59.999Z`);
  }

  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  const { data: rows, error } = await query
    .order("uploaded_at", { ascending: false })
    .limit(limit)
    .returns<Parameters<typeof mapDocumentRow>[0][]>();

  if (error) {
    throw new DomainError(
      `Failed to load documents: ${error.message}`,
      "DOCUMENT_LIST_FAILED",
      500,
    );
  }

  let baseDocs = (rows ?? []).map(mapDocumentRow);
  if (!showPricing) {
    baseDocs = baseDocs.filter(
      (d) => !WAREHOUSE_HIDDEN_CATEGORIES.has(d.documentType),
    );
  }

  if (baseDocs.length === 0) return [];

  const poIds = Array.from(
    new Set(baseDocs.map((d) => d.purchaseOrderId).filter(Boolean) as string[]),
  );
  const userIds = Array.from(
    new Set(baseDocs.map((d) => d.uploadedBy).filter(Boolean) as string[]),
  );

  const [posRes, usersRes] = await Promise.all([
    poIds.length > 0
      ? showPricing
        ? supabase
            .from("purchase_orders")
            .select("id, po_number, external_po_number, customer_id")
            .eq("company_id", session.company.id)
            .in("id", poIds)
            .returns<
              {
                id: string;
                po_number: string;
                external_po_number: string | null;
                customer_id: string;
              }[]
            >()
        : supabase
            .from("v_warehouse_po_items")
            .select("purchase_order_id, po_number, external_po_number")
            .eq("company_id", session.company.id)
            .in("purchase_order_id", poIds)
            .returns<
              {
                purchase_order_id: string;
                po_number: string;
                external_po_number: string | null;
              }[]
            >()
      : Promise.resolve({ data: [] }),
    userIds.length > 0
      ? supabase
          .from("users")
          .select("id, full_name")
          .eq("company_id", session.company.id)
          .in("id", userIds)
          .returns<{ id: string; full_name: string }[]>()
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
  ]);

  const poMap = new Map<
    string,
    {
      poNumber: string;
      externalPoNumber: string | null;
      customerId: string | null;
    }
  >();

  if (showPricing) {
    for (const p of (posRes.data ?? []) as {
      id: string;
      po_number: string;
      external_po_number: string | null;
      customer_id: string;
    }[]) {
      poMap.set(p.id, {
        poNumber: p.po_number,
        externalPoNumber: p.external_po_number,
        customerId: p.customer_id,
      });
    }
  } else {
    for (const p of (posRes.data ?? []) as {
      purchase_order_id: string;
      po_number: string;
      external_po_number: string | null;
    }[]) {
      if (!poMap.has(p.purchase_order_id)) {
        poMap.set(p.purchase_order_id, {
          poNumber: p.po_number,
          externalPoNumber: p.external_po_number,
          customerId: null,
        });
      }
    }
  }

  const custIds = showPricing
    ? Array.from(
        new Set(
          Array.from(poMap.values())
            .map((p) => p.customerId)
            .filter(Boolean) as string[],
        ),
      )
    : [];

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
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );

  let items: DocumentCenterItem[] = baseDocs.map((doc) => {
    const poInfo = doc.purchaseOrderId ? poMap.get(doc.purchaseOrderId) : undefined;
    const customerId = poInfo?.customerId ?? null;
    return {
      ...doc,
      poNumber: poInfo?.poNumber ?? null,
      externalPoNumber: poInfo?.externalPoNumber ?? null,
      customerId,
      customerName: customerId ? (custMap.get(customerId) ?? null) : null,
      uploadedByName: doc.uploadedBy
        ? (userMap.get(doc.uploadedBy) ?? null)
        : null,
    };
  });

  if (showPricing && filters.customerId) {
    items = items.filter((d) => d.customerId === filters.customerId);
  }

  const q = filters.search?.trim().toLowerCase();
  if (q) {
    items = items.filter(
      (d) =>
        d.fileName.toLowerCase().includes(q) ||
        (d.poNumber ?? "").toLowerCase().includes(q) ||
        (d.externalPoNumber ?? "").toLowerCase().includes(q) ||
        (d.customerName ?? "").toLowerCase().includes(q) ||
        (d.uploadedByName ?? "").toLowerCase().includes(q) ||
        (d.notes ?? "").toLowerCase().includes(q),
    );
  }

  return items;
}

export async function uploadStandaloneDocument(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  input: {
    documentType: DocumentCategory;
    purchaseOrderId?: string | null;
    notes?: string | null;
  },
  file: {
    fileName: string;
    mimeType: string;
    fileBytes: Uint8Array;
  },
) {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  if (
    !canViewPricing(session.user.role) &&
    WAREHOUSE_HIDDEN_CATEGORIES.has(input.documentType)
  ) {
    throw new PermissionDeniedError(
      "Warehouse accounts cannot upload financial documents.",
    );
  }

  let purchaseOrderId: string | null = input.purchaseOrderId || null;
  if (purchaseOrderId) {
    const { data: po } = await supabase
      .from("purchase_orders")
      .select("id")
      .eq("id", purchaseOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string }>();
    if (!po) {
      throw new ValidationError("Referenced Customer PO was not found.");
    }
    purchaseOrderId = po.id;
  }

  const refId = purchaseOrderId ?? randomUUID();
  const refType = purchaseOrderId ? "purchase_order" : "document_center";

  return uploadDocumentRecord(supabase, adminStorageClient, session, {
    documentType: input.documentType,
    referenceType: refType,
    referenceId: refId,
    purchaseOrderId,
    fileName: file.fileName,
    mimeType: file.mimeType,
    fileBytes: file.fileBytes,
    notes: input.notes ?? null,
  });
}

export async function archiveDocumentFromCenter(
  supabase: SupabaseClient,
  session: UserSessionContext,
  documentId: string,
  reason?: string | null,
): Promise<void> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const { data: doc } = await supabase
    .from("documents")
    .select("id, document_type")
    .eq("id", documentId)
    .eq("company_id", session.company.id)
    .maybeSingle<{ id: string; document_type: DocumentCategory }>();

  if (!doc) {
    throw new NotFoundError("Document not found.");
  }
  if (
    !canViewPricing(session.user.role) &&
    WAREHOUSE_HIDDEN_CATEGORIES.has(doc.document_type)
  ) {
    throw new PermissionDeniedError(
      "Warehouse accounts cannot archive financial documents.",
    );
  }

  await archiveDocumentRecord(supabase, session, documentId, reason);
}

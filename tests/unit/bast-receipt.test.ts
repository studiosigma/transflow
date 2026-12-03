import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  ImmutableDocumentError,
  PermissionDeniedError,
  QuantityExceededError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  attachBastDocument,
  createBast,
  transitionBastStatus,
  updateBastMetadata,
} from "@/services/bast.service";
import {
  createDeliveryReceipt,
  listDeliveryReceipts,
  transitionDeliveryReceiptStatus,
} from "@/services/delivery-receipt.service";
import type {
  BastStatus,
  DeliveryReceiptStatus,
  DeliveryStatus,
  UserRole,
  UserSessionContext,
} from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_GOODS_ID = "33333333-3333-4333-8333-333333333333";
const PRODUCT_SERVICE_ID = "33333333-3333-4333-8333-333333333339";
const PO_ID = "44444444-4444-4444-8444-444444444444";
const PO_ITEM_GOODS_ID = "55555555-5555-4555-8555-555555555551";
const PO_ITEM_SERVICE_ID = "55555555-5555-4555-8555-555555555552";
const SJ_ID = "66666666-6666-4666-8666-666666666661";
const SJ_ITEM_GOODS_ID = "66666666-6666-4666-8666-666666666662";
const INVOICE_ID = "88888888-8888-4888-8888-888888888888";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: `user-${role}`,
      companyId: COMPANY_ID,
      fullName: `Operator ${role}`,
      email: `${role}@transflow.local`,
      phone: null,
      role,
      isActive: true,
    },
    company: {
      id: COMPANY_ID,
      code: "TF",
      name: "PT Transflow",
      legalName: "PT Transflow",
      npwp: null,
      nib: null,
      address: null,
      city: null,
      province: null,
      postalCode: null,
      phone: null,
      email: null,
      website: null,
      defaultCurrency: "IDR",
      bankAccounts: [],
      isActive: true,
    },
    permissions: resolveEffectivePermissions(role),
  };
}

interface MockBastRow {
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

interface MockBastItemRow {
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

interface MockReceiptRow {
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
  status: DeliveryReceiptStatus;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

function makePhase9Mock(options: { sjStatus?: DeliveryStatus } = {}) {
  let bastSeq = 0;
  let drSeq = 0;
  let docSeq = 0;

  const po = {
    id: PO_ID,
    po_number: "PO-2026-00001",
    external_po_number: "EXT-PO-9",
    customer_id: CUSTOMER_ID,
    shipping_address: "Jl. Gatot Subroto Kav 50, Jakarta",
    status: "partial",
  };

  const poItems = [
    {
      id: PO_ITEM_GOODS_ID,
      line_no: 1,
      product_id: PRODUCT_GOODS_ID,
      sku_snapshot: "LPT-LEN-I5",
      product_name_snapshot: "Laptop Lenovo i5",
      unit_snapshot: "unit",
      item_type_snapshot: "goods",
      quantity: 10,
    },
    {
      id: PO_ITEM_SERVICE_ID,
      line_no: 2,
      product_id: PRODUCT_SERVICE_ID,
      sku_snapshot: "SRV-INSTALL",
      product_name_snapshot: "On-Site Installation & Setup",
      unit_snapshot: "manday",
      item_type_snapshot: "service",
      quantity: 10,
    },
  ];

  const sj = {
    id: SJ_ID,
    sj_number: "SJ-2026-00001",
    purchase_order_id: PO_ID,
    sales_order_id: null as string | null,
    customer_id: CUSTOMER_ID,
    shipping_address: "Jl. Gatot Subroto Kav 50, Jakarta",
    status: options.sjStatus ?? ("delivered" as DeliveryStatus),
  };

  const sjItems = [
    {
      id: SJ_ITEM_GOODS_ID,
      purchase_order_item_id: PO_ITEM_GOODS_ID,
      line_no: 1,
      product_id: PRODUCT_GOODS_ID,
      sku_snapshot: "LPT-LEN-I5",
      product_name_snapshot: "Laptop Lenovo i5",
      unit_snapshot: "unit",
      quantity: 4,
    },
  ];

  const basts: MockBastRow[] = [];
  const bastItems: MockBastItemRow[] = [];
  const receipts: MockReceiptRow[] = [];
  const auditLogs: Record<string, unknown>[] = [];
  const queriedTables: string[] = [];

  const client = {
    rpc: vi.fn(async (_fn: string, params: { p_sequence_type: string }) => {
      if (params.p_sequence_type === "BAST") {
        bastSeq += 1;
        return {
          data: `BAST-2026-${String(bastSeq).padStart(5, "0")}`,
          error: null,
        };
      }
      drSeq += 1;
      return {
        data: `DR-2026-${String(drSeq).padStart(5, "0")}`,
        error: null,
      };
    }),
    from: vi.fn((table: string) => {
      queriedTables.push(table);

      if (table === "purchase_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: po, error: null }),
              }),
              in: () => ({
                returns: async () => ({ data: [po], error: null }),
              }),
            }),
          }),
        };
      }

      if (table === "purchase_order_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  returns: async () => ({ data: poItems, error: null }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "delivery_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: sj, error: null }),
              }),
              in: () => ({
                returns: async () => ({ data: [sj], error: null }),
              }),
            }),
          }),
        };
      }

      if (table === "delivery_order_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  returns: async () => ({ data: sjItems, error: null }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "customers") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                returns: async () => ({
                  data: [
                    {
                      id: CUSTOMER_ID,
                      company_name: "PT ABC Indonesia",
                      customer_code: "CUST-001",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "invoices") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                returns: async () => ({
                  data: [{ id: INVOICE_ID, invoice_number: "INV-2026-00001" }],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "bast") {
        return {
          select: () => ({
            eq: (_c1: string, v1: string) => ({
              eq: (_c2: string, v2: string) => ({
                maybeSingle: async () => {
                  const found = basts.find((b) => b.id === v1 || b.id === v2);
                  return { data: found ?? null, error: null };
                },
                neq: (_c3: string, neqVal: string) => ({
                  returns: async () => ({
                    data: basts.filter((b) => b.status !== neqVal),
                    error: null,
                  }),
                }),
              }),
              in: () => ({
                returns: async () => ({
                  data: basts.map((b) => ({
                    id: b.id,
                    bast_number: b.bast_number,
                  })),
                  error: null,
                }),
              }),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockBastRow = {
                  id: `77777777-7777-4777-8777-77777777777${basts.length + 1}`,
                  company_id: String(payload.company_id),
                  bast_number: String(payload.bast_number),
                  purchase_order_id: String(payload.purchase_order_id),
                  sales_order_id:
                    (payload.sales_order_id as string | null) ?? null,
                  delivery_order_id:
                    (payload.delivery_order_id as string | null) ?? null,
                  customer_id: String(payload.customer_id),
                  bast_date: String(payload.bast_date),
                  handover_location:
                    (payload.handover_location as string | null) ?? null,
                  receiver_name: String(payload.receiver_name),
                  receiver_position:
                    (payload.receiver_position as string | null) ?? null,
                  receiver_phone:
                    (payload.receiver_phone as string | null) ?? null,
                  issuer_name: (payload.issuer_name as string | null) ?? null,
                  issuer_position:
                    (payload.issuer_position as string | null) ?? null,
                  signature_document_id: null,
                  attachment_document_id: null,
                  status: payload.status as BastStatus,
                  signed_at: null,
                  notes: (payload.notes as string | null) ?? null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-29T10:00:00.000Z",
                  updated_at: "2026-11-29T10:00:00.000Z",
                };
                basts.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_c1: string, idVal: string) => ({
              eq: () => {
                const applyPatch = () => {
                  const idx = basts.findIndex((b) => b.id === idVal);
                  if (idx === -1) return null;
                  const updated = {
                    ...basts[idx]!,
                    ...payload,
                  } as MockBastRow;
                  basts[idx] = updated;
                  return updated;
                };
                return {
                  error: null,
                  select: () => ({
                    single: async () => ({
                      data: applyPatch(),
                      error: null,
                    }),
                  }),
                  then: (
                    onFulfilled: (val: { error: null }) => unknown,
                  ) => {
                    applyPatch();
                    return Promise.resolve({ error: null }).then(onFulfilled);
                  },
                };
              },
            }),
          }),
        };
      }

      if (table === "bast_items") {
        return {
          select: () => ({
            eq: () => ({
              in: (_col: string, bastIds: string[]) => ({
                returns: async () => ({
                  data: bastItems.filter((i) => bastIds.includes(i.bast_id)),
                  error: null,
                }),
              }),
            }),
          }),
          insert: async (rows: Omit<MockBastItemRow, "id">[]) => {
            for (const r of rows) {
              bastItems.push({ ...r, id: `bi-${bastItems.length + 1}` });
            }
            return { error: null };
          },
        };
      }

      if (table === "delivery_receipts") {
        const builder = {
          select: (_cols?: string, opts?: { head?: boolean }) => {
            if (opts?.head) {
              return {
                eq: () => ({
                  eq: () => ({
                    neq: async () => ({ count: 0, error: null }),
                  }),
                }),
              };
            }
            const chain = {
              eq: () => chain,
              order: () => chain,
              returns: async () => ({ data: receipts, error: null }),
              maybeSingle: async () => ({
                data: receipts[0] ?? null,
                error: null,
              }),
            };
            return chain;
          },
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockReceiptRow = {
                  id: `99999999-9999-4999-8999-99999999999${receipts.length + 1}`,
                  company_id: String(payload.company_id),
                  receipt_number: String(payload.receipt_number),
                  receipt_kind: payload.receipt_kind as "goods" | "document",
                  purchase_order_id: String(payload.purchase_order_id),
                  delivery_order_id:
                    (payload.delivery_order_id as string | null) ?? null,
                  bast_id: (payload.bast_id as string | null) ?? null,
                  invoice_id: (payload.invoice_id as string | null) ?? null,
                  customer_id: String(payload.customer_id),
                  received_date: String(payload.received_date),
                  receiver_name: String(payload.receiver_name),
                  receiver_position:
                    (payload.receiver_position as string | null) ?? null,
                  document_id: null,
                  notes: (payload.notes as string | null) ?? null,
                  status: payload.status as DeliveryReceiptStatus,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-29T10:00:00.000Z",
                  updated_at: "2026-11-29T10:00:00.000Z",
                };
                receipts.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_c1: string, idVal: string) => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    const idx = receipts.findIndex((r) => r.id === idVal);
                    if (idx === -1) return { data: null, error: null };
                    const updated = {
                      ...receipts[idx]!,
                      ...payload,
                    } as MockReceiptRow;
                    receipts[idx] = updated;
                    return { data: updated, error: null };
                  },
                }),
              }),
            }),
          }),
        };
        return builder;
      }

      if (table === "documents") {
        return {
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                docSeq += 1;
                return {
                  data: {
                    id: `dddddddd-dddd-4ddd-8ddd-${String(docSeq).padStart(12, "0")}`,
                    ...payload,
                    uploaded_at: "2026-11-29T10:05:00.000Z",
                    is_archived: false,
                  },
                  error: null,
                };
              },
            }),
          }),
        };
      }

      if (table === "audit_logs") {
        return {
          insert: (entry: Record<string, unknown>) => {
            auditLogs.push(entry);
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: `aud-${auditLogs.length}`,
                    created_at: "2026-11-29T10:00:00.000Z",
                    ...entry,
                  },
                  error: null,
                }),
              }),
            };
          },
        };
      }

      throw new Error(`Unexpected mock table: ${table}`);
    }),
  } as unknown as SupabaseClient;

  const adminStorageClient = {
    storage: {
      from: () => ({
        upload: vi.fn(async () => ({ error: null })),
        remove: vi.fn(async () => ({ error: null })),
      }),
    },
  } as unknown as SupabaseClient;

  return {
    client,
    adminStorageClient,
    getAuditLogs: () => auditLogs,
    getQueriedTables: () => queriedTables,
  };
}

describe("Phase 9 — BAST & Delivery Receipt Lifecycle + Quantity & Immutability Guards", () => {
  it("enforces BAST quantity <= Surat Jalan quantity and rejects non-dispatched SJ", async () => {
    const draftSjMock = makePhase9Mock({ sjStatus: "prepared" });
    await expect(
      createBast(draftSjMock.client, makeSession("warehouse"), {
        deliveryOrderId: SJ_ID,
        bastDate: "2026-11-29",
        receiverName: "Budi Santoso",
        initialStatus: "issued",
        items: [
          {
            deliveryOrderItemId: SJ_ITEM_GOODS_ID,
            purchaseOrderItemId: PO_ITEM_GOODS_ID,
            quantity: 2,
          },
        ],
      }),
    ).rejects.toThrowError(DocumentStateError);

    const mock = makePhase9Mock({ sjStatus: "delivered" });
    const warehouse = makeSession("warehouse");

    // SJ delivered 4 units -> BAST 1 takes 3 units (remaining 1)
    const bast1 = await createBast(mock.client, warehouse, {
      deliveryOrderId: SJ_ID,
      bastDate: "2026-11-29",
      receiverName: "Budi Santoso",
      receiverPosition: "Head of IT",
      initialStatus: "issued",
      items: [
        {
          deliveryOrderItemId: SJ_ITEM_GOODS_ID,
          purchaseOrderItemId: PO_ITEM_GOODS_ID,
          quantity: 3,
        },
      ],
    });
    expect(bast1.bastNumber).toBe("BAST-2026-00001");

    // Trying to BAST 2 more units on 1 remaining throws QuantityExceededError
    await expect(
      createBast(mock.client, warehouse, {
        deliveryOrderId: SJ_ID,
        bastDate: "2026-11-29",
        receiverName: "Budi Santoso",
        initialStatus: "issued",
        items: [
          {
            deliveryOrderItemId: SJ_ITEM_GOODS_ID,
            purchaseOrderItemId: PO_ITEM_GOODS_ID,
            quantity: 2,
          },
        ],
      }),
    ).rejects.toThrowError(QuantityExceededError);

    // Remaining 1 unit succeeds cleanly
    const bast2 = await createBast(mock.client, warehouse, {
      deliveryOrderId: SJ_ID,
      bastDate: "2026-11-30",
      receiverName: "Budi Santoso",
      initialStatus: "issued",
      items: [
        {
          deliveryOrderItemId: SJ_ITEM_GOODS_ID,
          purchaseOrderItemId: PO_ITEM_GOODS_ID,
          quantity: 1,
        },
      ],
    });
    expect(bast2.bastNumber).toBe("BAST-2026-00002");
  });

  it("allows direct PO service BAST without Surat Jalan while rejecting physical goods bypass", async () => {
    const mock = makePhase9Mock();
    const sales = makeSession("sales");

    // Physical goods item without Surat Jalan -> blocked (Business Rule D-3)
    await expect(
      createBast(mock.client, sales, {
        purchaseOrderId: PO_ID,
        bastDate: "2026-11-29",
        receiverName: "Siti Rahma",
        initialStatus: "issued",
        items: [{ purchaseOrderItemId: PO_ITEM_GOODS_ID, quantity: 2 }],
      }),
    ).rejects.toThrowError(ValidationError);

    // Service item 6/10 succeeds directly without SJ
    const srvBast = await createBast(mock.client, sales, {
      purchaseOrderId: PO_ID,
      bastDate: "2026-11-29",
      receiverName: "Siti Rahma",
      initialStatus: "issued",
      items: [{ purchaseOrderItemId: PO_ITEM_SERVICE_ID, quantity: 6 }],
    });
    expect(srvBast.deliveryOrderId).toBeNull();

    // Service item 5/4 remaining -> blocked with QuantityExceededError
    await expect(
      createBast(mock.client, sales, {
        purchaseOrderId: PO_ID,
        bastDate: "2026-11-30",
        receiverName: "Siti Rahma",
        initialStatus: "issued",
        items: [{ purchaseOrderItemId: PO_ITEM_SERVICE_ID, quantity: 5 }],
      }),
    ).rejects.toThrowError(/Quantity BAST jasa melebihi sisa quantity PO/);
  });

  it("enforces signature proof before signed transition and locks signed/completed BAST immutable", async () => {
    const mock = makePhase9Mock();
    const sales = makeSession("sales");

    const bast = await createBast(mock.client, sales, {
      deliveryOrderId: SJ_ID,
      bastDate: "2026-11-29",
      receiverName: "Andi Wijaya",
      initialStatus: "issued",
      items: [
        {
          deliveryOrderItemId: SJ_ITEM_GOODS_ID,
          purchaseOrderItemId: PO_ITEM_GOODS_ID,
          quantity: 4,
        },
      ],
    });

    // Cannot mark signed without signature or attachment proof
    await expect(
      transitionBastStatus(mock.client, sales, {
        bastId: bast.id,
        nextStatus: "signed",
      }),
    ).rejects.toThrowError(/signature or signed BAST attachment/);

    // Attach digital signature PNG
    await attachBastDocument(
      mock.client,
      mock.adminStorageClient,
      sales,
      bast.id,
      "signature",
      {
        fileName: "sig.png",
        mimeType: "image/png",
        fileBytes: new Uint8Array([1, 2, 3, 4]),
      },
    );

    const signed = await transitionBastStatus(mock.client, sales, {
      bastId: bast.id,
      nextStatus: "signed",
    });
    expect(signed.status).toBe("signed");
    expect(signed.signedAt).not.toBeNull();

    // Signed BAST is strictly immutable for metadata updates and new attachments
    await expect(
      updateBastMetadata(mock.client, makeSession("admin"), {
        bastId: bast.id,
        bastDate: "2026-11-30",
        receiverName: "Tampered Name",
      }),
    ).rejects.toThrowError(ImmutableDocumentError);

    await expect(
      attachBastDocument(
        mock.client,
        mock.adminStorageClient,
        makeSession("admin"),
        bast.id,
        "attachment",
        {
          fileName: "late.pdf",
          mimeType: "application/pdf",
          fileBytes: new Uint8Array([1, 2, 3]),
        },
      ),
    ).rejects.toThrowError(ImmutableDocumentError);

    // Move signed -> completed, and verify cannot transition out of completed
    const completed = await transitionBastStatus(mock.client, sales, {
      bastId: bast.id,
      nextStatus: "completed",
    });
    expect(completed.status).toBe("completed");
    await expect(
      transitionBastStatus(mock.client, makeSession("admin"), {
        bastId: bast.id,
        nextStatus: "cancelled",
        reason: "Cannot cancel completed BAST",
      }),
    ).rejects.toThrowError(DocumentStateError);
  });

  it("supports goods/document Delivery Receipts while preserving Warehouse isolation from invoices", async () => {
    const mock = makePhase9Mock();

    // Warehouse blocked if attempting to link financial invoiceId
    await expect(
      createDeliveryReceipt(mock.client, makeSession("warehouse"), {
        receiptKind: "document",
        purchaseOrderId: PO_ID,
        invoiceId: INVOICE_ID,
        receivedDate: "2026-11-29",
        receiverName: "Resepsionis",
        initialStatus: "confirmed",
      }),
    ).rejects.toThrowError(ValidationError);

    // Finance records document handover receipt referencing invoice
    const docReceipt = await createDeliveryReceipt(
      mock.client,
      makeSession("finance"),
      {
        receiptKind: "document",
        purchaseOrderId: PO_ID,
        invoiceId: INVOICE_ID,
        receivedDate: "2026-11-29",
        receiverName: "Ibu Lina (Finance Receptionist)",
        receiverPosition: "AP Admin",
        initialStatus: "confirmed",
        notes: "Diserahkan Invoice + Faktur Pajak asli",
      },
    );
    expect(docReceipt.receiptNumber).toBe("DR-2026-00001");
    expect(docReceipt.invoiceId).toBe(INVOICE_ID);

    // Warehouse listing Delivery Receipts skips `invoices` table and strips invoiceId
    const queriesBefore = mock.getQueriedTables().length;
    const warehouseList = await listDeliveryReceipts(
      mock.client,
      makeSession("warehouse"),
    );
    const warehouseQueries = mock.getQueriedTables().slice(queriesBefore);
    expect(warehouseQueries).not.toContain("invoices");
    expect(warehouseList[0]?.invoiceId).toBeNull();
    expect(warehouseList[0]?.invoiceNumber).toBeNull();

    // Sales cannot cancel a confirmed Delivery Receipt (requires document.cancel_final)
    await expect(
      transitionDeliveryReceiptStatus(mock.client, makeSession("sales"), {
        deliveryReceiptId: docReceipt.id,
        nextStatus: "cancelled",
        reason: "Duplicate receipt entry",
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // Admin cancels cleanly with audit reason
    const cancelled = await transitionDeliveryReceiptStatus(
      mock.client,
      makeSession("admin"),
      {
        deliveryReceiptId: docReceipt.id,
        nextStatus: "cancelled",
        reason: "Superseded by revised handover folder",
      },
    );
    expect(cancelled.status).toBe("cancelled");
  });
});

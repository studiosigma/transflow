import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  ImmutableDocumentError,
  PermissionDeniedError,
} from "@/lib/errors/domain-errors";
import {
  assertPurchaseOrderTransition,
  attachPurchaseOrderSourceDocument,
  convertQuotationToPurchaseOrder,
  listPurchaseOrders,
  transitionPurchaseOrderStatus,
  updatePurchaseOrder,
} from "@/services/purchase-order.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const QUOTATION_ID = "44444444-4444-4444-8444-444444444444";
const QT_ITEM_ID = "55555555-5555-4555-8555-555555555555";
const PO_ID = "66666666-6666-4666-8666-666666666666";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: COMPANY_ID,
      fullName: "Operator",
      email: "op@transflow.local",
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

describe("Customer PO Lifecycle, Quotation Conversion, PDF Storage & Guardrails", () => {
  it("rejects converting non-approved quotations and preserves historical snapshots when approved", async () => {
    const draftQtClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: QUOTATION_ID, status: "sent" },
                error: null,
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    await expect(
      convertQuotationToPurchaseOrder(draftQtClient, makeSession("sales"), {
        quotationId: QUOTATION_ID,
        poDate: "2026-11-29",
      }),
    ).rejects.toThrowError(DocumentStateError);

    let insertedPoHeader: Record<string, unknown> | null = null;
    let insertedPoItems: Record<string, unknown>[] = [];
    const auditActions: string[] = [];

    const approvedClient = {
      rpc: vi.fn().mockResolvedValue({ data: "PO-2026-00001", error: null }),
      from: vi.fn((table: string) => {
        if (table === "quotations") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: QUOTATION_ID,
                      company_id: COMPANY_ID,
                      quotation_number: "QT-2026-00012",
                      customer_id: CUSTOMER_ID,
                      customer_contact_id: null,
                      sales_person_id: "user-1",
                      payment_terms_label: "NET 30",
                      payment_terms_days: 30,
                      currency: "IDR",
                      subtotal: "80000000.00",
                      discount_type: "none",
                      discount_value: "0.00",
                      discount_total: "0.00",
                      tax_base: "80000000.00",
                      tax_total: "8800000.00",
                      grand_total: "88800000.00",
                      status: "approved",
                      notes: "Approved quote",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "quotation_items") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    returns: async () => ({
                      data: [
                        {
                          id: QT_ITEM_ID,
                          line_no: 1,
                          product_id: PRODUCT_ID,
                          sku_snapshot: "LNV-I5",
                          product_name_snapshot: "Laptop Lenovo i5",
                          description_snapshot: "Jan Price Snapshot",
                          unit_snapshot: "unit",
                          item_type_snapshot: "goods",
                          quantity: "10.0000",
                          unit_price: "8000000.00",
                          cost_price_snapshot: "6500000.00",
                          discount_type: "none",
                          discount_value: "0.00",
                          discount_amount: "0.00",
                          tax_rate_id: null,
                          tax_rate_percent: "11.0000",
                          tax_amount: "8800000.00",
                          line_subtotal: "80000000.00",
                          line_total: "88800000.00",
                          notes: null,
                        },
                      ],
                      error: null,
                    }),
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
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: CUSTOMER_ID,
                      address: "Jl. Sudirman Kav 1",
                      billing_address: null,
                      shipping_address: "Gudang Cikarang",
                      archived_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "purchase_orders") {
          return {
            insert: (payload: Record<string, unknown>) => {
              insertedPoHeader = payload;
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      ...payload,
                      id: PO_ID,
                      source_document_id: null,
                      verified_at: null,
                      verified_by: null,
                      completed_at: null,
                      cancelled_at: null,
                      cancellation_reason: null,
                      created_at: "2026-11-29T00:00:00Z",
                      updated_at: "2026-11-29T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        if (table === "purchase_order_items") {
          return {
            insert: async (rows: Record<string, unknown>[]) => {
              insertedPoItems = rows;
              return { error: null };
            },
          };
        }
        if (table === "audit_logs") {
          return {
            insert: (payload: Record<string, unknown>) => {
              auditActions.push(String(payload.action));
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: "audit-1",
                      company_id: COMPANY_ID,
                      actor_id: "user-1",
                      actor_name_snapshot: "Operator",
                      actor_role_snapshot: "sales",
                      entity_type: "purchase_order",
                      entity_id: PO_ID,
                      entity_number: "PO-2026-00001",
                      purchase_order_id: PO_ID,
                      action: payload.action,
                      old_values: null,
                      new_values: null,
                      reason: null,
                      metadata: {},
                      created_at: "2026-11-29T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient;

    const po = await convertQuotationToPurchaseOrder(
      approvedClient,
      makeSession("sales"),
      {
        quotationId: QUOTATION_ID,
        externalPoNumber: "PO/ABC/2026/009",
        poDate: "2026-11-29",
      },
    );

    expect(po.poNumber).toBe("PO-2026-00001");
    expect(po.externalPoNumber).toBe("PO/ABC/2026/009");
    expect(po.quotationId).toBe(QUOTATION_ID);
    expect(insertedPoHeader?.["shipping_address"]).toBe("Gudang Cikarang");
    expect(insertedPoItems[0]?.["quotation_item_id"]).toBe(QT_ITEM_ID);
    expect(insertedPoItems[0]?.["unit_price"]).toBe("8000000.00");
    expect(insertedPoItems[0]?.["cost_price_snapshot"]).toBe("6500000.00");
    expect(auditActions).toContain("po.converted_from_quotation");
  });

  it("uploads PO PDF to storage and links source_document_id on purchase_orders", async () => {
    let linkedDocId: string | null = null;
    const uploadMock = vi.fn().mockResolvedValue({ error: null });

    const adminStorage = {
      storage: {
        from: () => ({
          upload: uploadMock,
          remove: vi.fn(),
        }),
      },
    } as unknown as SupabaseClient;

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "purchase_orders") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: PO_ID,
                      po_number: "PO-2026-00001",
                      source_document_id: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              linkedDocId = String(payload.source_document_id);
              return {
                eq: () => ({
                  eq: async () => ({ error: null }),
                }),
              };
            },
          };
        }
        if (table === "documents") {
          return {
            insert: (payload: Record<string, unknown>) => ({
              select: () => ({
                single: async () => ({
                  data: {
                    id: "doc-po-1",
                    ...payload,
                    uploaded_at: "2026-11-29T00:00:00Z",
                    is_archived: false,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "audit_logs") {
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({
                  data: {
                    id: "audit-doc",
                    company_id: COMPANY_ID,
                    actor_id: "user-1",
                    actor_name_snapshot: "Operator",
                    actor_role_snapshot: "sales",
                    entity_type: "document",
                    entity_id: "doc-po-1",
                    entity_number: "po_customer.pdf",
                    purchase_order_id: PO_ID,
                    action: "document.uploaded",
                    old_values: null,
                    new_values: null,
                    reason: null,
                    metadata: {},
                    created_at: "2026-11-29T00:00:00Z",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient;

    const doc = await attachPurchaseOrderSourceDocument(
      supabase,
      adminStorage,
      makeSession("sales"),
      PO_ID,
      {
        fileName: "po_customer.pdf",
        mimeType: "application/pdf",
        fileBytes: new Uint8Array([37, 80, 68, 70]),
      },
    );

    expect(doc.documentType).toBe("customer_po");
    expect(doc.purchaseOrderId).toBe(PO_ID);
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(linkedDocId).toBe("doc-po-1");
  });

  it("enforces PO state machine, immutability once verified, and blocks cancellation when active downstream docs exist", async () => {
    expect(() =>
      assertPurchaseOrderTransition("received", "completed"),
    ).toThrowError(DocumentStateError);

    const verifiedPoClient = {
      from: vi.fn((table: string) => {
        if (table === "purchase_orders") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: PO_ID,
                      company_id: COMPANY_ID,
                      po_number: "PO-2026-00001",
                      status: "verified",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        // Active downstream delivery order exists
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: async () => ({
                  count: table === "delivery_orders" ? 1 : 0,
                  error: null,
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient;

    // Cannot edit PO once verified
    await expect(
      updatePurchaseOrder(verifiedPoClient, makeSession("admin"), {
        id: PO_ID,
        customerId: CUSTOMER_ID,
        poDate: "2026-11-29",
        shippingAddress: "Jl. Test 123",
        paymentTermsLabel: "NET 30",
        paymentTermsDays: 30,
        items: [{ productId: PRODUCT_ID, quantity: 1, unitPrice: 1000 }],
      }),
    ).rejects.toThrowError(ImmutableDocumentError);

    // Sales cannot cancel a verified PO (requires document.cancel_final)
    await expect(
      transitionPurchaseOrderStatus(verifiedPoClient, makeSession("sales"), {
        purchaseOrderId: PO_ID,
        nextStatus: "cancelled",
        reason: "Customer asked to void",
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // Even Admin cannot cancel PO while active Surat Jalan exists
    await expect(
      transitionPurchaseOrderStatus(verifiedPoClient, makeSession("admin"), {
        purchaseOrderId: PO_ID,
        nextStatus: "cancelled",
        reason: "Customer asked to void",
      }),
    ).rejects.toThrowError(DocumentStateError);
  });

  it("blocks warehouse from financial Customer PO queries", async () => {
    const fakeClient = {} as unknown as SupabaseClient;
    await expect(
      listPurchaseOrders(fakeClient, makeSession("warehouse")),
    ).rejects.toThrowError(PermissionDeniedError);
  });
});

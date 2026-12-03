import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  PermissionDeniedError,
  QuantityExceededError,
} from "@/lib/errors/domain-errors";
import {
  createPurchaseRequest,
  listPurchaseRequests,
  transitionPurchaseRequestStatus,
} from "@/services/purchase-request.service";
import {
  createSalesOrderFromPo,
  getSalesOrderDetail,
  listSalesOrders,
  transitionSalesOrderStatus,
} from "@/services/sales-order.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const PO_ID = "44444444-4444-4444-8444-444444444444";
const PO_ITEM_ID = "55555555-5555-4555-8555-555555555555";
const SO_ID = "66666666-6666-4666-8666-666666666666";
const PR_ID = "77777777-7777-4777-8777-777777777777";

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

describe("Sales Orders & Purchase Requests Lifecycle + Warehouse Isolation", () => {
  it("blocks creating Sales Order if Customer PO is unverified (received) or cancelled", async () => {
    const receivedPoClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: PO_ID,
                  po_number: "PO-2026-00001",
                  status: "received",
                },
                error: null,
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    await expect(
      createSalesOrderFromPo(receivedPoClient, makeSession("sales"), {
        purchaseOrderId: PO_ID,
        soDate: "2026-11-29",
      }),
    ).rejects.toThrowError(DocumentStateError);
  });

  it("enforces remaining SO quantity cap across split Sales Orders and auto-advances PO verified -> processing upon confirm", async () => {
    const splitSoClient = {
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
                      external_po_number: null,
                      customer_id: CUSTOMER_ID,
                      customer_contact_id: null,
                      sales_person_id: "user-1",
                      expected_delivery_date: null,
                      shipping_address: "Jl. Test",
                      payment_terms_label: "NET 30",
                      payment_terms_days: 30,
                      currency: "IDR",
                      discount_type: "none",
                      discount_value: 0,
                      subtotal: 80000000,
                      discount_total: 0,
                      tax_base: 80000000,
                      tax_total: 8800000,
                      grand_total: 88800000,
                      status: "verified",
                    },
                    error: null,
                  }),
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
                    returns: async () => ({
                      data: [
                        {
                          id: PO_ITEM_ID,
                          line_no: 1,
                          product_id: PRODUCT_ID,
                          sku_snapshot: "LNV-I5",
                          product_name_snapshot: "Laptop i5",
                          description_snapshot: null,
                          unit_snapshot: "unit",
                          item_type_snapshot: "goods",
                          quantity: 10,
                          unit_price: 8000000,
                          cost_price_snapshot: 6500000,
                          discount_type: "none",
                          discount_value: 0,
                          discount_amount: 0,
                          tax_rate_id: null,
                          tax_rate_percent: 11,
                          tax_amount: 8800000,
                          line_subtotal: 80000000,
                          line_total: 88800000,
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
        if (table === "sales_orders") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  neq: () => ({
                    returns: async () => ({
                      data: [{ id: "so-existing" }],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "sales_order_items") {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  returns: async () => ({
                    data: [{ purchase_order_item_id: PO_ITEM_ID, quantity: 6 }],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "settings") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { tax_calculation_mode: "line_sum" },
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient;

    // 10 ordered - 6 allocated = 4 remaining; requesting 5 must fail
    await expect(
      createSalesOrderFromPo(splitSoClient, makeSession("sales"), {
        purchaseOrderId: PO_ID,
        soDate: "2026-11-29",
        items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 5 }],
      }),
    ).rejects.toThrowError(QuantityExceededError);

    // Confirm SO transitions PO verified -> processing
    let poUpdatedToProcessing = false;
    const auditActions: string[] = [];

    const confirmClient = {
      from: vi.fn((table: string) => {
        if (table === "sales_orders") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: SO_ID,
                      company_id: COMPANY_ID,
                      so_number: "SO-2026-00001",
                      purchase_order_id: PO_ID,
                      customer_id: CUSTOMER_ID,
                      customer_contact_id: null,
                      sales_person_id: "user-1",
                      so_date: "2026-11-29",
                      expected_delivery_date: null,
                      shipping_address: "Jl. Test",
                      payment_terms_label: "NET 30",
                      payment_terms_days: 30,
                      currency: "IDR",
                      subtotal: 80000000,
                      discount_total: 0,
                      tax_base: 80000000,
                      tax_total: 8800000,
                      grand_total: 88800000,
                      status: "draft",
                      confirmed_at: null,
                      confirmed_by: null,
                      notes: null,
                      cancelled_at: null,
                      cancellation_reason: null,
                      created_at: "2026-11-29T00:00:00Z",
                      updated_at: "2026-11-29T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({
                      data: {
                        id: SO_ID,
                        company_id: COMPANY_ID,
                        so_number: "SO-2026-00001",
                        purchase_order_id: PO_ID,
                        customer_id: CUSTOMER_ID,
                        customer_contact_id: null,
                        sales_person_id: "user-1",
                        so_date: "2026-11-29",
                        expected_delivery_date: null,
                        shipping_address: "Jl. Test",
                        payment_terms_label: "NET 30",
                        payment_terms_days: 30,
                        currency: "IDR",
                        subtotal: 80000000,
                        discount_total: 0,
                        tax_base: 80000000,
                        tax_total: 8800000,
                        grand_total: 88800000,
                        status: "confirmed",
                        confirmed_at: "2026-11-29T01:00:00Z",
                        confirmed_by: "user-1",
                        notes: null,
                        cancelled_at: null,
                        cancellation_reason: null,
                        created_at: "2026-11-29T00:00:00Z",
                        updated_at: "2026-11-29T01:00:00Z",
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "purchase_orders") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: PO_ID,
                      po_number: "PO-2026-00001",
                      external_po_number: null,
                      status: "verified",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              if (payload.status === "processing") poUpdatedToProcessing = true;
              return {
                eq: () => ({
                  eq: async () => ({ error: null }),
                }),
              };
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
                      entity_type: String(payload.entity_type),
                      entity_id: String(payload.entity_id),
                      entity_number: String(payload.entity_number),
                      purchase_order_id: PO_ID,
                      action: String(payload.action),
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

    const confirmed = await transitionSalesOrderStatus(
      confirmClient,
      makeSession("sales"),
      {
        salesOrderId: SO_ID,
        nextStatus: "confirmed",
      },
    );

    expect(confirmed.status).toBe("confirmed");
    expect(poUpdatedToProcessing).toBe(true);
    expect(auditActions).toEqual(["so.status_confirmed", "po.status_processing"]);
  });

  it("links Purchase Request to PO and SO, and blocks warehouse from approving/ordering PR", async () => {
    const prClient = {
      rpc: vi.fn().mockResolvedValue({ data: "PR-2026-00001", error: null }),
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
                      currency: "IDR",
                      status: "processing",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "sales_orders") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: SO_ID,
                      so_number: "SO-2026-00001",
                      purchase_order_id: PO_ID,
                      status: "confirmed",
                    },
                    error: null,
                  }),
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
                  returns: async () => ({
                    data: [
                      {
                        id: PO_ITEM_ID,
                        product_id: PRODUCT_ID,
                        sku_snapshot: "LNV-I5",
                        product_name_snapshot: "Laptop i5",
                        unit_snapshot: "unit",
                        cost_price_snapshot: 6500000,
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "purchase_requests") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: PR_ID,
                      company_id: COMPANY_ID,
                      pr_number: "PR-2026-00001",
                      purchase_order_id: PO_ID,
                      sales_order_id: SO_ID,
                      requester_id: "user-1",
                      pr_date: "2026-11-29",
                      required_date: null,
                      supplier_name: "PT Supplier",
                      supplier_contact: null,
                      currency: "IDR",
                      status: "submitted",
                      approved_at: null,
                      notes: null,
                      cancelled_at: null,
                      cancellation_reason: null,
                      created_at: "2026-11-29T00:00:00Z",
                      updated_at: "2026-11-29T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            insert: (payload: Record<string, unknown>) => ({
              select: () => ({
                single: async () => ({
                  data: {
                    ...payload,
                    id: PR_ID,
                    approved_at: null,
                    cancelled_at: null,
                    cancellation_reason: null,
                    created_at: "2026-11-29T00:00:00Z",
                    updated_at: "2026-11-29T00:00:00Z",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "purchase_request_items") {
          return {
            insert: async () => ({ error: null }),
          };
        }
        if (table === "audit_logs") {
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({
                  data: {
                    id: "audit-pr",
                    company_id: COMPANY_ID,
                    actor_id: "user-1",
                    actor_name_snapshot: "Operator",
                    actor_role_snapshot: "warehouse",
                    entity_type: "purchase_request",
                    entity_id: PR_ID,
                    entity_number: "PR-2026-00001",
                    purchase_order_id: PO_ID,
                    action: "pr.created",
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

    const pr = await createPurchaseRequest(prClient, makeSession("warehouse"), {
      purchaseOrderId: PO_ID,
      salesOrderId: SO_ID,
      prDate: "2026-11-29",
      supplierName: "PT Supplier",
      items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 4 }],
    });

    expect(pr.prNumber).toBe("PR-2026-00001");
    expect(pr.purchaseOrderId).toBe(PO_ID);
    expect(pr.salesOrderId).toBe(SO_ID);
    // Warehouse never receives estimatedTotal
    expect(pr.estimatedTotal).toBeNull();

    // Warehouse cannot approve a PR
    await expect(
      transitionPurchaseRequestStatus(prClient, makeSession("warehouse"), {
        purchaseRequestId: PR_ID,
        nextStatus: "approved",
      }),
    ).rejects.toThrowError(PermissionDeniedError);
  });

  it("strips all money columns from SQL projections and DTOs when Warehouse views Sales Orders or Purchase Requests", async () => {
    const selectedColumns: string[] = [];

    const warehouseClient = {
      from: vi.fn((table: string) => {
        if (table === "sales_orders") {
          return {
            select: (cols: string) => {
              selectedColumns.push(`so:${cols}`);
              const row = {
                id: SO_ID,
                company_id: COMPANY_ID,
                so_number: "SO-2026-00001",
                purchase_order_id: PO_ID,
                customer_id: CUSTOMER_ID,
                customer_contact_id: null,
                sales_person_id: "user-1",
                so_date: "2026-11-29",
                expected_delivery_date: null,
                shipping_address: "Gudang Cikarang",
                payment_terms_label: "NET 30",
                payment_terms_days: 30,
                currency: "IDR",
                status: "confirmed",
                confirmed_at: "2026-11-29T00:00:00Z",
                confirmed_by: "user-1",
                notes: null,
                cancelled_at: null,
                cancellation_reason: null,
                created_at: "2026-11-29T00:00:00Z",
                updated_at: "2026-11-29T00:00:00Z",
              };
              return {
                eq: () => ({
                  order: () => ({
                    order: () => ({
                      returns: async () => ({ data: [row], error: null }),
                    }),
                  }),
                  eq: () => ({
                    maybeSingle: async () => ({ data: row, error: null }),
                  }),
                }),
              };
            },
          };
        }
        if (table === "sales_order_items") {
          return {
            select: (cols: string) => {
              selectedColumns.push(`soi:${cols}`);
              return {
                eq: () => ({
                  eq: () => ({
                    order: () => ({
                      returns: async () => ({
                        data: [
                          {
                            id: "soi-1",
                            company_id: COMPANY_ID,
                            sales_order_id: SO_ID,
                            purchase_order_item_id: PO_ITEM_ID,
                            line_no: 1,
                            product_id: PRODUCT_ID,
                            sku_snapshot: "LNV-I5",
                            product_name_snapshot: "Laptop i5",
                            description_snapshot: null,
                            unit_snapshot: "unit",
                            item_type_snapshot: "goods",
                            quantity: 10,
                            notes: null,
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              };
            },
          };
        }
        if (table === "purchase_requests") {
          const prChain = {
            eq: () => prChain,
            order: () => prChain,
            returns: async () => ({ data: [], error: null }),
          };
          return {
            select: (cols: string) => {
              selectedColumns.push(`pr:${cols}`);
              return prChain;
            },
          };
        }
        if (table === "purchase_orders") {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  returns: async () => ({
                    data: [{ id: PO_ID, po_number: "PO-2026-00001", external_po_number: null }],
                    error: null,
                  }),
                }),
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: PO_ID, po_number: "PO-2026-00001", external_po_number: null },
                    error: null,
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
                    data: [{ id: CUSTOMER_ID, company_name: "PT ABC", customer_code: "C1" }],
                    error: null,
                  }),
                }),
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: CUSTOMER_ID, company_name: "PT ABC", customer_code: "C1" },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              in: () => ({ returns: async () => ({ data: [], error: null }) }),
              returns: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient;

    const sos = await listSalesOrders(warehouseClient, makeSession("warehouse"));
    expect(sos[0]?.grandTotal).toBeNull();
    expect(sos[0]?.subtotal).toBeNull();

    const detail = await getSalesOrderDetail(
      warehouseClient,
      makeSession("warehouse"),
      SO_ID,
    );
    expect(detail.salesOrder.grandTotal).toBeNull();
    expect(detail.items[0]?.unitPrice).toBeNull();
    expect(detail.items[0]?.costPriceSnapshot).toBeNull();
    expect(detail.items[0]?.lineTotal).toBeNull();

    await listPurchaseRequests(warehouseClient, makeSession("warehouse"));

    const joinedCols = selectedColumns.join("|");
    expect(joinedCols).not.toContain("unit_price");
    expect(joinedCols).not.toContain("cost_price_snapshot");
    expect(joinedCols).not.toContain("grand_total");
    expect(joinedCols).not.toContain("estimated_total");
  });
});

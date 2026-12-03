import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  PermissionDeniedError,
  QuantityExceededError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  assertDeliveryTransition,
  computePoDeliveryAvailability,
  createDeliveryOrder,
  getDeliveryOrderDetail,
  transitionDeliveryStatus,
  validateDeliveryQuantities,
} from "@/services/delivery.service";
import type { DeliveryStatus, UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_LAPTOP_ID = "33333333-3333-4333-8333-333333333333";
const PRODUCT_PRINTER_ID = "33333333-3333-4333-8333-333333333334";
const PO_ID = "44444444-4444-4444-8444-444444444444";
const PO_ITEM_LAPTOP_ID = "55555555-5555-4555-8555-555555555555";
const PO_ITEM_PRINTER_ID = "55555555-5555-4555-8555-555555555556";
const SO_ID = "66666666-6666-4666-8666-666666666666";
const SJ_1_ID = "77777777-7777-4777-8777-777777777771";
const SJ_2_ID = "77777777-7777-4777-8777-777777777772";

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

interface MockDoStoreRow {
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

interface MockDoItemStoreRow {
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
  unit_price_snapshot: string | number;
  notes: string | null;
}

function makeStatefulDeliveryMock(options: {
  poStatus?: "received" | "verified" | "processing" | "partial";
  poItems?: {
    id: string;
    line_no: number;
    product_id: string | null;
    sku_snapshot: string;
    product_name_snapshot: string;
    unit_snapshot: string;
    item_type_snapshot: "goods" | "service" | "bundle";
    quantity: number;
    unit_price: number;
  }[];
  allowOverridePolicy?: boolean;
  activeBastCount?: number;
} = {}) {
  let seq = 0;
  let poState = {
    id: PO_ID,
    po_number: "PO-2026-00001",
    external_po_number: "EXT-001",
    customer_id: CUSTOMER_ID,
    customer_contact_id: null as string | null,
    shipping_address: "Jl. Sudirman Kav 1, Jakarta",
    status: options.poStatus ?? "verified",
  };
  let soState = {
    id: SO_ID,
    so_number: "SO-2026-00001",
    purchase_order_id: PO_ID,
    status: "confirmed",
  };

  const poItems =
    options.poItems ?? [
      {
        id: PO_ITEM_LAPTOP_ID,
        line_no: 1,
        product_id: PRODUCT_LAPTOP_ID,
        sku_snapshot: "LPT-LEN-I5",
        product_name_snapshot: "Laptop Lenovo i5",
        unit_snapshot: "unit",
        item_type_snapshot: "goods" as const,
        quantity: 10,
        unit_price: 8_000_000,
      },
    ];

  const deliveryOrders: MockDoStoreRow[] = [];
  const deliveryItems: MockDoItemStoreRow[] = [];
  const auditLogs: Record<string, unknown>[] = [];
  const selectColumnsLog: Record<string, string[]> = {};

  const client = {
    rpc: vi.fn(async () => {
      seq += 1;
      return {
        data: `SJ-2026-${String(seq).padStart(5, "0")}`,
        error: null,
      };
    }),
    from: vi.fn((table: string) => {
      if (table === "purchase_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: poState, error: null }),
              }),
            }),
          }),
          update: (payload: { status?: "partial" | "processing" }) => ({
            eq: () => ({
              eq: async () => {
                if (payload.status) {
                  poState = { ...poState, status: payload.status };
                }
                return { error: null };
              },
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

      if (table === "sales_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: soState, error: null }),
              }),
            }),
          }),
          update: (payload: { status?: string }) => ({
            eq: () => ({
              eq: async () => {
                if (payload.status) {
                  soState = { ...soState, status: payload.status };
                }
                return { error: null };
              },
            }),
          }),
        };
      }

      if (table === "sales_order_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                returns: async () => ({
                  data: poItems.map((p, i) => ({
                    id: `soi-${i + 1}`,
                    purchase_order_item_id: p.id,
                  })),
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
                data: {
                  allow_over_delivery_with_override:
                    options.allowOverridePolicy ?? true,
                },
                error: null,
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
                    company_name: "PT ABC Indonesia",
                    customer_code: "CUST-001",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "delivery_orders") {
        return {
          select: () => ({
            eq: (_col1: string, val1: string) => ({
              eq: (_col2: string, val2: string) => ({
                maybeSingle: async () => {
                  const found = deliveryOrders.find(
                    (d) => d.id === val1 || d.id === val2,
                  );
                  return { data: found ?? null, error: null };
                },
                neq: (_col3: string, neqVal: string) => ({
                  returns: async () => ({
                    data: deliveryOrders
                      .filter((d) => d.status !== neqVal)
                      .map((d) => ({ id: d.id, status: d.status })),
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const newRow: MockDoStoreRow = {
                  id:
                    deliveryOrders.length === 0
                      ? SJ_1_ID
                      : deliveryOrders.length === 1
                        ? SJ_2_ID
                        : `77777777-7777-4777-8777-77777777777${deliveryOrders.length + 1}`,
                  company_id: String(payload.company_id),
                  sj_number: String(payload.sj_number),
                  purchase_order_id: String(payload.purchase_order_id),
                  sales_order_id:
                    (payload.sales_order_id as string | null) ?? null,
                  customer_id: String(payload.customer_id),
                  customer_contact_id:
                    (payload.customer_contact_id as string | null) ?? null,
                  delivery_date: String(payload.delivery_date),
                  shipping_address: String(payload.shipping_address),
                  driver_name: (payload.driver_name as string | null) ?? null,
                  vehicle_number:
                    (payload.vehicle_number as string | null) ?? null,
                  expedition_name:
                    (payload.expedition_name as string | null) ?? null,
                  tracking_number:
                    (payload.tracking_number as string | null) ?? null,
                  status: payload.status as DeliveryStatus,
                  is_override: Boolean(payload.is_override),
                  override_reason:
                    (payload.override_reason as string | null) ?? null,
                  override_approved_by:
                    (payload.override_approved_by as string | null) ?? null,
                  dispatched_at:
                    (payload.dispatched_at as string | null) ?? null,
                  delivered_at: (payload.delivered_at as string | null) ?? null,
                  notes: (payload.notes as string | null) ?? null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-29T10:00:00.000Z",
                  updated_at: "2026-11-29T10:00:00.000Z",
                };
                deliveryOrders.push(newRow);
                return { data: newRow, error: null };
              },
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_c1: string, idVal: string) => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    const idx = deliveryOrders.findIndex((d) => d.id === idVal);
                    if (idx === -1) return { data: null, error: null };
                    const updated = {
                      ...deliveryOrders[idx]!,
                      ...payload,
                    } as MockDoStoreRow;
                    deliveryOrders[idx] = updated;
                    return { data: updated, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }

      if (table === "delivery_order_items") {
        return {
          select: (cols: string) => {
            selectColumnsLog[table] = [
              ...(selectColumnsLog[table] ?? []),
              cols,
            ];
            return {
              eq: (_c1: string, val1: string) => ({
                eq: () => ({
                  order: () => ({
                    returns: async () => ({
                      data: deliveryItems
                        .filter((i) => i.delivery_order_id === val1)
                        .map((item) => {
                          if (!cols.includes("unit_price_snapshot")) {
                            return Object.fromEntries(
                              Object.entries(item).filter(
                                ([key]) => key !== "unit_price_snapshot",
                              ),
                            );
                          }
                          return item;
                        }),
                      error: null,
                    }),
                  }),
                  returns: async () => ({
                    data: deliveryItems.filter(
                      (i) => i.delivery_order_id === val1,
                    ),
                    error: null,
                  }),
                }),
                in: (_c2: string, doIds: string[]) => ({
                  returns: async () => ({
                    data: deliveryItems.filter((i) =>
                      doIds.includes(i.delivery_order_id),
                    ),
                    error: null,
                  }),
                }),
              }),
            };
          },
          insert: async (rows: Omit<MockDoItemStoreRow, "id">[]) => {
            for (const row of rows) {
              deliveryItems.push({
                ...row,
                id: `doi-${deliveryItems.length + 1}`,
              });
            }
            return { error: null };
          },
        };
      }

      if (table === "bast") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: async () => ({
                  count: options.activeBastCount ?? 0,
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "delivery_receipts" || table === "invoices") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: async () => ({ count: 0, error: null }),
              }),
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

  return {
    client,
    getPoState: () => poState,
    getSoState: () => soState,
    getDeliveryOrders: () => deliveryOrders,
    getAuditLogs: () => auditLogs,
    getSelectColumnsLog: () => selectColumnsLog,
  };
}

describe("Phase 8 — Surat Jalan, Partial Delivery & Over-Delivery Control", () => {
  it("enforces mandatory Phase 8 scenario: PO 10 -> Delivery 4 -> Delivery 6 -> Reject 11 / excess", async () => {
    const mock = makeStatefulDeliveryMock();
    const warehouse = makeSession("warehouse");

    // Attempt 11 units straight away on PO 10 -> blocked
    await expect(
      createDeliveryOrder(mock.client, warehouse, {
        purchaseOrderId: PO_ID,
        deliveryDate: "2026-11-29",
        initialStatus: "prepared",
        items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 11 }],
      }),
    ).rejects.toThrowError(QuantityExceededError);

    // Delivery 1: 4 units -> remaining becomes 6, parent PO moves to partial upon delivered
    const sj1 = await createDeliveryOrder(mock.client, warehouse, {
      purchaseOrderId: PO_ID,
      salesOrderId: SO_ID,
      deliveryDate: "2026-11-29",
      initialStatus: "delivered",
      items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 4 }],
    });
    expect(sj1.sjNumber).toBe("SJ-2026-00001");
    expect(mock.getPoState().status).toBe("partial");
    expect(mock.getSoState().status).toBe("processing");

    // Attempt 7 units when only 6 remain -> blocked with remaining qty error
    await expect(
      createDeliveryOrder(mock.client, warehouse, {
        purchaseOrderId: PO_ID,
        deliveryDate: "2026-11-29",
        initialStatus: "prepared",
        items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 7 }],
      }),
    ).rejects.toThrowError(/Quantity pengiriman melebihi sisa quantity PO/);

    // Delivery 2: remaining 6 units -> succeeds cleanly
    const sj2 = await createDeliveryOrder(mock.client, warehouse, {
      purchaseOrderId: PO_ID,
      deliveryDate: "2026-11-30",
      initialStatus: "delivered",
      items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 6 }],
    });
    expect(sj2.sjNumber).toBe("SJ-2026-00002");

    // Check PO fulfillment summary via Warehouse detail view (no price leakage)
    const detailWarehouse = await getDeliveryOrderDetail(
      mock.client,
      warehouse,
      sj2.id,
    );
    expect(detailWarehouse.poFulfillmentSummary.deliveryStatus).toBe(
      "completed",
    );
    expect(detailWarehouse.poFulfillmentSummary.items[0]?.remainingQty).toBe(
      "0.0000",
    );
    expect(detailWarehouse.items[0]?.unitPriceSnapshot).toBeNull();

    // Check select columns for Warehouse never requested unit_price_snapshot
    const doiSelects = mock.getSelectColumnsLog().delivery_order_items ?? [];
    expect(
      doiSelects.some((c) => !c.includes("unit_price_snapshot")),
    ).toBe(true);

    // Check non-warehouse role receives frozen snapshot unit price
    const detailSales = await getDeliveryOrderDetail(
      mock.client,
      makeSession("sales"),
      sj2.id,
    );
    expect(detailSales.items[0]?.unitPriceSnapshot).toBe("8000000.00");

    // Further delivery after 10/10 shipped -> blocked
    await expect(
      createDeliveryOrder(mock.client, warehouse, {
        purchaseOrderId: PO_ID,
        deliveryDate: "2026-12-01",
        initialStatus: "prepared",
        items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 1 }],
      }),
    ).rejects.toThrowError(QuantityExceededError);
  });

  it("computes multi-SKU partial delivery progress accurately (10 Laptop + 5 Printer)", () => {
    const poItems = [
      {
        purchaseOrderItemId: PO_ITEM_LAPTOP_ID,
        lineNo: 1,
        productId: PRODUCT_LAPTOP_ID,
        skuSnapshot: "LPT-LEN-I5",
        productNameSnapshot: "Laptop Lenovo i5",
        unitSnapshot: "unit",
        itemTypeSnapshot: "goods" as const,
        orderedQty: 10,
      },
      {
        purchaseOrderItemId: PO_ITEM_PRINTER_ID,
        lineNo: 2,
        productId: PRODUCT_PRINTER_ID,
        skuSnapshot: "PRT-EPS-L3210",
        productNameSnapshot: "Printer Epson L3210",
        unitSnapshot: "unit",
        itemTypeSnapshot: "goods" as const,
        orderedQty: 5,
      },
    ];

    // Delivery 1: 4 Laptop + 5 Printer
    const afterDel1 = computePoDeliveryAvailability(poItems, [
      {
        deliveryOrderId: SJ_1_ID,
        status: "delivered",
        purchaseOrderItemId: PO_ITEM_LAPTOP_ID,
        quantity: 4,
      },
      {
        deliveryOrderId: SJ_1_ID,
        status: "delivered",
        purchaseOrderItemId: PO_ITEM_PRINTER_ID,
        quantity: 5,
      },
    ]);
    expect(afterDel1.deliveryStatus).toBe("partial");
    expect(afterDel1.items[0]?.deliveredQty).toBe("4.0000");
    expect(afterDel1.items[0]?.remainingQty).toBe("6.0000");
    expect(afterDel1.items[1]?.deliveredQty).toBe("5.0000");
    expect(afterDel1.items[1]?.remainingQty).toBe("0.0000");

    // Delivery 2: remaining 6 Laptop
    const afterDel2 = computePoDeliveryAvailability(poItems, [
      {
        deliveryOrderId: SJ_1_ID,
        status: "delivered",
        purchaseOrderItemId: PO_ITEM_LAPTOP_ID,
        quantity: 4,
      },
      {
        deliveryOrderId: SJ_1_ID,
        status: "delivered",
        purchaseOrderItemId: PO_ITEM_PRINTER_ID,
        quantity: 5,
      },
      {
        deliveryOrderId: SJ_2_ID,
        status: "delivered",
        purchaseOrderItemId: PO_ITEM_LAPTOP_ID,
        quantity: 6,
      },
    ]);
    expect(afterDel2.deliveryStatus).toBe("completed");
    expect(afterDel2.items[0]?.remainingQty).toBe("0.0000");
    expect(afterDel2.items[1]?.remainingQty).toBe("0.0000");
  });

  it("enforces over-delivery override RBAC, policy flag, mandatory reason, and audit logging", async () => {
    const mock = makeStatefulDeliveryMock({ allowOverridePolicy: true });

    // Non-admin role forbidden from over-delivery override
    await expect(
      createDeliveryOrder(mock.client, makeSession("warehouse"), {
        purchaseOrderId: PO_ID,
        deliveryDate: "2026-11-29",
        initialStatus: "prepared",
        isOverride: true,
        overrideReason: "Customer requested 1 bonus replacement unit",
        items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 11 }],
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // Policy disabling over-delivery override rejects Admin even with reason
    const disabledMock = makeStatefulDeliveryMock({
      allowOverridePolicy: false,
    });
    await expect(
      createDeliveryOrder(disabledMock.client, makeSession("admin"), {
        purchaseOrderId: PO_ID,
        deliveryDate: "2026-11-29",
        initialStatus: "prepared",
        isOverride: true,
        overrideReason: "Emergency shipment requested by director",
        items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 11 }],
      }),
    ).rejects.toThrowError(ValidationError);

    // Pure validator rejects missing override reason
    expect(() =>
      validateDeliveryQuantities(
        [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 12 }],
        [
          {
            purchaseOrderItemId: PO_ITEM_LAPTOP_ID,
            lineNo: 1,
            productId: PRODUCT_LAPTOP_ID,
            skuSnapshot: "LPT-LEN-I5",
            productNameSnapshot: "Laptop Lenovo i5",
            unitSnapshot: "unit",
            itemTypeSnapshot: "goods",
            orderedQty: "10.0000",
            allocatedQty: "0.0000",
            deliveredQty: "0.0000",
            remainingQty: "10.0000",
          },
        ],
        {
          isOverride: true,
          overrideReason: "ok",
          allowOverridePolicy: true,
        },
      ),
    ).toThrowError(ValidationError);

    // Admin with valid reason & enabled policy succeeds and logs audit event
    const overridden = await createDeliveryOrder(
      mock.client,
      makeSession("admin"),
      {
        purchaseOrderId: PO_ID,
        deliveryDate: "2026-11-29",
        initialStatus: "delivered",
        isOverride: true,
        overrideReason: "Approved extra unit per addendum memo #42",
        items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 11 }],
      },
    );
    expect(overridden.isOverride).toBe(true);
    expect(overridden.overrideReason).toBe(
      "Approved extra unit per addendum memo #42",
    );
    const overrideLog = mock
      .getAuditLogs()
      .find((a) => a.action === "delivery.created_with_override");
    expect(overrideLog).toBeDefined();
    expect(overrideLog?.reason).toBe(
      "Approved extra unit per addendum memo #42",
    );
  });

  it("enforces delivery state transitions and blocks cancelling when downstream BAST exists", async () => {
    expect(() => assertDeliveryTransition("completed", "cancelled")).toThrowError(
      DocumentStateError,
    );

    const mockWithBast = makeStatefulDeliveryMock({ activeBastCount: 1 });
    const sj = await createDeliveryOrder(
      mockWithBast.client,
      makeSession("warehouse"),
      {
        purchaseOrderId: PO_ID,
        deliveryDate: "2026-11-29",
        initialStatus: "prepared",
        items: [{ purchaseOrderItemId: PO_ITEM_LAPTOP_ID, quantity: 5 }],
      },
    );

    const delivered = await transitionDeliveryStatus(
      mockWithBast.client,
      makeSession("warehouse"),
      {
        deliveryOrderId: sj.id,
        nextStatus: "delivered",
      },
    );
    expect(delivered.status).toBe("delivered");

    // Non-admin cannot cancel final delivered SJ
    await expect(
      transitionDeliveryStatus(mockWithBast.client, makeSession("sales"), {
        deliveryOrderId: sj.id,
        nextStatus: "cancelled",
        reason: "Customer asked to hold delivery",
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // Even admin cannot cancel if active BAST references this SJ
    await expect(
      transitionDeliveryStatus(mockWithBast.client, makeSession("admin"), {
        deliveryOrderId: sj.id,
        nextStatus: "cancelled",
        reason: "Trying to void after BAST exists",
      }),
    ).rejects.toThrowError(/Cannot cancel Surat Jalan while active BAST/);
  });
});

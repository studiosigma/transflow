import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  buildProductLineSnapshot,
  computeGrossMargin,
  getProductDetail,
  listProducts,
  updateProductPrice,
} from "@/services/product-price.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const PRODUCT_ID = "44444444-4444-4444-8444-444444444444";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: COMPANY_ID,
      fullName: "Actor",
      email: "actor@transflow.local",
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

describe("Product Catalog, Price History & Snapshot Isolation", () => {
  it("computes exact decimal gross margin amount and percentage", () => {
    const margin = computeGrossMargin("6400000.00", "8000000.00");
    expect(margin.marginAmount).toBe("1600000.00");
    expect(margin.marginPercent).toBe("20.00");

    const zero = computeGrossMargin("0", "0");
    expect(zero.marginAmount).toBe("0.00");
    expect(zero.marginPercent).toBe("0.00");
  });

  it("keeps historical transaction snapshots isolated when master product prices change over time", async () => {
    // 01 Jan 2026: Laptop Lenovo i5 = Rp8.000.000 (snapshot for older transaction)
    const janSnapshot = buildProductLineSnapshot(
      {
        id: PRODUCT_ID,
        sku: "LNV-I5",
        name: "Laptop Lenovo i5",
        description: "16GB / 512GB",
        unit: "unit",
        itemType: "goods",
        taxCategory: "taxable",
        defaultTaxRateId: "tax-ppn11",
      },
      { costPrice: "6500000.00", sellingPrice: "8000000.00" },
      { id: "tax-ppn11", ratePercent: "11" },
    );

    expect(janSnapshot.unitPrice).toBe("8000000.00");
    expect(janSnapshot.costPriceSnapshot).toBe("6500000.00");
    expect(janSnapshot.taxRatePercent).toBe("11.0000");

    // Simulate price progression: 01 Jan (8.000.000) -> 01 Mar (8.250.000)
    const historyInserts: Record<string, unknown>[] = [];
    const priceInserts: Record<string, unknown>[] = [];
    let closedPrior = false;

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "products") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: PRODUCT_ID,
                      company_id: COMPANY_ID,
                      sku: "LNV-I5",
                      name: "Laptop Lenovo i5",
                      archived_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "product_prices") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: "price-jan",
                        company_id: COMPANY_ID,
                        product_id: PRODUCT_ID,
                        currency: "IDR",
                        cost_price: 6500000,
                        selling_price: 8000000,
                        effective_from: "2026-01-01",
                        effective_to: null,
                        is_current: true,
                        updated_by: "user-1",
                        created_at: "2026-01-01T00:00:00Z",
                        updated_at: "2026-01-01T00:00:00Z",
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              if (payload.is_current === false) closedPrior = true;
              return {
                eq: () => ({
                  eq: async () => ({ error: null }),
                }),
              };
            },
            insert: (payload: Record<string, unknown>) => {
              priceInserts.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: "price-mar",
                      company_id: COMPANY_ID,
                      product_id: PRODUCT_ID,
                      currency: payload.currency,
                      cost_price: payload.cost_price,
                      selling_price: payload.selling_price,
                      effective_from: payload.effective_from,
                      effective_to: null,
                      is_current: true,
                      updated_by: "user-1",
                      created_at: "2026-03-01T00:00:00Z",
                      updated_at: "2026-03-01T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        if (table === "price_histories") {
          return {
            insert: (payload: Record<string, unknown>) => {
              historyInserts.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: "hist-mar",
                      company_id: COMPANY_ID,
                      product_id: PRODUCT_ID,
                      currency: payload.currency,
                      old_cost_price: payload.old_cost_price,
                      new_cost_price: payload.new_cost_price,
                      old_selling_price: payload.old_selling_price,
                      new_selling_price: payload.new_selling_price,
                      effective_date: payload.effective_date,
                      reason: payload.reason,
                      changed_by: "user-1",
                      created_at: "2026-03-01T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        if (table === "audit_logs") {
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({
                  data: {
                    id: "audit-1",
                    company_id: COMPANY_ID,
                    actor_id: "user-1",
                    actor_name_snapshot: "Actor",
                    actor_role_snapshot: "admin",
                    entity_type: "product_price",
                    entity_id: PRODUCT_ID,
                    entity_number: "LNV-I5",
                    purchase_order_id: null,
                    action: "product_price.updated",
                    old_values: null,
                    new_values: null,
                    reason: "Vendor Q1 increase",
                    metadata: {},
                    created_at: "2026-03-01T00:00:00Z",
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

    const updated = await updateProductPrice(mockSupabase, makeSession("admin"), {
      productId: PRODUCT_ID,
      currency: "IDR",
      costPrice: 6700000,
      sellingPrice: 8250000,
      effectiveDate: "2026-03-01",
      reason: "Vendor Q1 increase",
    });

    expect(closedPrior).toBe(true);
    expect(priceInserts).toHaveLength(1);
    expect(historyInserts).toHaveLength(1);
    expect(updated.history.oldSellingPrice).toBe("8000000.00");
    expect(updated.history.newSellingPrice).toBe("8250000.00");

    // New transaction takes new snapshot, while old January snapshot remains 8,000,000.00
    const marSnapshot = buildProductLineSnapshot(
      {
        id: PRODUCT_ID,
        sku: "LNV-I5",
        name: "Laptop Lenovo i5",
        description: "16GB / 512GB",
        unit: "unit",
        itemType: "goods",
        taxCategory: "exempt",
        defaultTaxRateId: "tax-ppn11",
      },
      updated.price,
      { id: "tax-ppn11", ratePercent: "11" },
    );

    expect(janSnapshot.unitPrice).toBe("8000000.00");
    expect(marSnapshot.unitPrice).toBe("8250000.00");
    expect(marSnapshot.taxRatePercent).toBe("0.0000"); // exempt product ignores taxable rate
  });

  it("blocks non-admins from updating prices and rejects no-op or backdated price updates", async () => {
    const fakeClient = {} as unknown as SupabaseClient;
    await expect(
      updateProductPrice(fakeClient, makeSession("sales"), {
        productId: PRODUCT_ID,
        currency: "IDR",
        costPrice: 7000000,
        sellingPrice: 8500000,
        effectiveDate: "2026-03-01",
        reason: "Unauthorized price bump",
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    const mockNoOpClient = {
      from: vi.fn((table: string) => {
        if (table === "products") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: PRODUCT_ID,
                      company_id: COMPANY_ID,
                      sku: "LNV-I5",
                      archived_at: null,
                    },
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
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: "price-1",
                      company_id: COMPANY_ID,
                      product_id: PRODUCT_ID,
                      currency: "IDR",
                      cost_price: 6500000,
                      selling_price: 8000000,
                      effective_from: "2026-03-01",
                      is_current: true,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient;

    // No-op change
    await expect(
      updateProductPrice(mockNoOpClient, makeSession("admin"), {
        productId: PRODUCT_ID,
        currency: "IDR",
        costPrice: 6500000,
        sellingPrice: 8000000,
        effectiveDate: "2026-04-01",
        reason: "Unchanged values",
      }),
    ).rejects.toThrowError(ValidationError);

    // Backdated effectiveDate < 2026-03-01
    await expect(
      updateProductPrice(mockNoOpClient, makeSession("admin"), {
        productId: PRODUCT_ID,
        currency: "IDR",
        costPrice: 6600000,
        sellingPrice: 8200000,
        effectiveDate: "2026-02-01",
        reason: "Backdated attempt",
      }),
    ).rejects.toThrowError(ValidationError);
  });

  it("completely isolates Warehouse users from reading product prices, margins, and price histories", async () => {
    const queriedTables: string[] = [];

    const mockWarehouseClient = {
      from: vi.fn((table: string) => {
        queriedTables.push(table);
        if (table === "products") {
          const sampleProductRow = {
            id: PRODUCT_ID,
            company_id: COMPANY_ID,
            category_id: null,
            sku: "LNV-I5",
            name: "Laptop Lenovo i5",
            brand: "Lenovo",
            description: "16GB",
            unit: "unit",
            item_type: "goods",
            tax_category: "taxable",
            default_tax_rate_id: "tax-1",
            is_active: true,
            archived_at: null,
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          };
          const listQueryChain = {
            is: () => listQueryChain,
            returns: async () => ({ data: [sampleProductRow], error: null }),
          };
          return {
            select: () => ({
              eq: () => ({
                order: () => listQueryChain,
                eq: () => ({
                  maybeSingle: async () => ({
                    data: sampleProductRow,
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "product_categories") {
          return {
            select: () => ({
              eq: () => ({
                returns: async () => ({ data: [], error: null }),
              }),
            }),
          };
        }
        throw new Error(`Warehouse must never query financial table: ${table}`);
      }),
    } as unknown as SupabaseClient;

    const list = await listProducts(mockWarehouseClient, makeSession("warehouse"));
    expect(list).toHaveLength(1);
    expect(list[0]?.currentPrice).toBeNull();
    expect(list[0]?.grossMarginAmount).toBeNull();
    expect(list[0]?.grossMarginPercent).toBeNull();
    expect(list[0]?.defaultTaxRateId).toBeNull();

    const detail = await getProductDetail(
      mockWarehouseClient,
      makeSession("warehouse"),
      PRODUCT_ID,
    );
    expect(detail.product.currentPrice).toBeNull();
    expect(detail.priceHistory).toEqual([]);
    expect(queriedTables).not.toContain("product_prices");
    expect(queriedTables).not.toContain("price_histories");
  });
});

import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  ImmutableDocumentError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  assertQuotationTransition,
  createQuotation,
  getEffectiveQuotationStatus,
  listQuotations,
  transitionQuotationStatus,
  updateQuotation,
} from "@/services/quotation.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const TAX_ID = "44444444-4444-4444-8444-444444444444";
const QUOTATION_ID = "55555555-5555-4555-8555-555555555555";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: COMPANY_ID,
      fullName: "Sales Exec",
      email: "sales@transflow.local",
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

describe("Quotation Workflow, Snapshot Totals, Immutability & RBAC", () => {
  it("evaluates expiry and enforces quotation workflow state machine transitions", () => {
    expect(
      getEffectiveQuotationStatus("sent", "2026-11-20", "2026-11-29"),
    ).toBe("expired");
    expect(
      getEffectiveQuotationStatus("approved", "2026-11-20", "2026-11-29"),
    ).toBe("approved");

    expect(() =>
      assertQuotationTransition("draft", "sent", "2026-12-15", "2026-11-29"),
    ).not.toThrow();

    expect(() =>
      assertQuotationTransition(
        "sent",
        "approved",
        "2026-11-20",
        "2026-11-29",
      ),
    ).toThrowError(DocumentStateError);

    expect(() =>
      assertQuotationTransition(
        "rejected",
        "approved",
        "2026-12-15",
        "2026-11-29",
      ),
    ).toThrowError(DocumentStateError);
  });

  it("creates quotation with atomic QT number, server-resolved cost/tax snapshots, and exact decimal totals", async () => {
    let insertedHeader: Record<string, unknown> | null = null;
    let insertedItems: Record<string, unknown>[] = [];
    const auditLogs: unknown[] = [];

    const mockSupabase = {
      rpc: vi.fn().mockResolvedValue({
        data: "QT-2026-00001",
        error: null,
      }),
      from: vi.fn((table: string) => {
        if (table === "customers") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: CUSTOMER_ID,
                      tax_status: "pkp",
                      archived_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "products") {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  returns: async () => ({
                    data: [
                      {
                        id: PRODUCT_ID,
                        sku: "LNV-I5",
                        name: "Laptop Lenovo i5",
                        description: "16GB RAM",
                        unit: "unit",
                        item_type: "goods",
                        tax_category: "taxable",
                        default_tax_rate_id: TAX_ID,
                        is_active: true,
                        archived_at: null,
                      },
                    ],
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
                in: () => ({
                  eq: () => ({
                    returns: async () => ({
                      data: [{ product_id: PRODUCT_ID, cost_price: 6500000 }],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "tax_rates") {
          return {
            select: () => ({
              eq: () => ({
                returns: async () => ({
                  data: [{ id: TAX_ID, rate_percent: 11, is_active: true }],
                  error: null,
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
                    default_tax_rate_id: TAX_ID,
                    tax_calculation_mode: "line_sum",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "quotations") {
          return {
            insert: (payload: Record<string, unknown>) => {
              insertedHeader = payload;
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      ...payload,
                      id: QUOTATION_ID,
                      approved_at: null,
                      approved_by: null,
                      rejected_reason: null,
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
        if (table === "quotation_items") {
          return {
            insert: async (rows: Record<string, unknown>[]) => {
              insertedItems = rows;
              return { error: null };
            },
          };
        }
        if (table === "audit_logs") {
          return {
            insert: (payload: unknown) => {
              auditLogs.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: "audit-1",
                      company_id: COMPANY_ID,
                      actor_id: "user-1",
                      actor_name_snapshot: "Sales Exec",
                      actor_role_snapshot: "sales",
                      entity_type: "quotation",
                      entity_id: QUOTATION_ID,
                      entity_number: "QT-2026-00001",
                      purchase_order_id: null,
                      action: "quotation.created",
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

    const created = await createQuotation(mockSupabase, makeSession("sales"), {
      customerId: CUSTOMER_ID,
      quotationDate: "2026-11-29",
      validUntil: "2026-12-15",
      paymentTermsLabel: "NET 30",
      paymentTermsDays: 30,
      currency: "IDR",
      headerDiscountType: "none",
      headerDiscountValue: 0,
      items: [
        {
          productId: PRODUCT_ID,
          quantity: 10,
          unitPrice: 8000000,
          discountType: "none",
          discountValue: 0,
        },
      ],
    });

    expect(created.quotationNumber).toBe("QT-2026-00001");
    // 10 * 8,000,000 = 80,000,000 + 11% PPN (8,800,000) = 88,800,000
    expect(insertedHeader?.["subtotal"]).toBe("80000000.00");
    expect(insertedHeader?.["tax_total"]).toBe("8800000.00");
    expect(insertedHeader?.["grand_total"]).toBe("88800000.00");
    expect(insertedItems).toHaveLength(1);
    expect(insertedItems[0]?.["cost_price_snapshot"]).toBe("6500000.00");
    expect(insertedItems[0]?.["sku_snapshot"]).toBe("LNV-I5");
    expect(auditLogs).toHaveLength(1);
  });

  it("enforces immutability on finalized quotations and requires rejection reason", async () => {
    const mockApprovedClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: QUOTATION_ID,
                  company_id: COMPANY_ID,
                  quotation_number: "QT-2026-00001",
                  customer_id: CUSTOMER_ID,
                  status: "approved",
                  valid_until: "2026-12-15",
                },
                error: null,
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    await expect(
      updateQuotation(mockApprovedClient, makeSession("sales"), {
        id: QUOTATION_ID,
        customerId: CUSTOMER_ID,
        quotationDate: "2026-11-29",
        validUntil: "2026-12-15",
        paymentTermsLabel: "NET 30",
        paymentTermsDays: 30,
        currency: "IDR",
        items: [{ productId: PRODUCT_ID, quantity: 1, unitPrice: 1000 }],
      }),
    ).rejects.toThrowError(ImmutableDocumentError);

    const mockDraftClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: QUOTATION_ID,
                  company_id: COMPANY_ID,
                  quotation_number: "QT-2026-00001",
                  status: "draft",
                  valid_until: "2026-12-15",
                },
                error: null,
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    await expect(
      transitionQuotationStatus(mockDraftClient, makeSession("sales"), {
        quotationId: QUOTATION_ID,
        nextStatus: "rejected",
      }),
    ).rejects.toThrowError(ValidationError);
  });

  it("enforces RBAC: blocks Warehouse from viewing quotations and Finance from creating quotations", async () => {
    const fakeClient = {} as unknown as SupabaseClient;

    await expect(
      listQuotations(fakeClient, makeSession("warehouse")),
    ).rejects.toThrowError(PermissionDeniedError);

    await expect(
      createQuotation(fakeClient, makeSession("finance"), {
        customerId: CUSTOMER_ID,
        quotationDate: "2026-11-29",
        validUntil: "2026-12-15",
        paymentTermsLabel: "NET 30",
        paymentTermsDays: 30,
        items: [{ productId: PRODUCT_ID, quantity: 1, unitPrice: 1000 }],
      }),
    ).rejects.toThrowError(PermissionDeniedError);
  });
});

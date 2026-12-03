import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  customerCreateSchema,
  isValidNpwp,
} from "@/lib/validators/customer";
import {
  addCustomerContact,
  computeCustomerTransactionSummary,
  createCustomer,
  listCustomers,
  updateCustomer,
} from "@/services/customer.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "33333333-3333-4333-8333-333333333333";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: COMPANY_ID,
      fullName: "Sales Rep",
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

describe("Customer Validators, Transaction Summary & RBAC", () => {
  it("validates Indonesian 15/16-digit NPWP and enforces NPWP requirement for PKP", () => {
    expect(isValidNpwp("01.234.567.8-901.000")).toBe(true);
    expect(isValidNpwp("3201234567890001")).toBe(true);
    expect(isValidNpwp("12345")).toBe(false);

    const pkpMissingNpwp = customerCreateSchema.safeParse({
      companyName: "PT ABC Indonesia",
      address: "Jl. Sudirman No. 1, Jakarta",
      defaultPaymentTermsDays: 30,
      paymentTermsLabel: "NET 30",
      taxStatus: "pkp",
    });
    expect(pkpMissingNpwp.success).toBe(false);

    const nonPkpWithoutNpwp = customerCreateSchema.safeParse({
      companyName: "CV Karya Mandiri",
      companyType: "CV",
      address: "Jl. Diponegoro No. 5, Bandung",
      defaultPaymentTermsDays: 14,
      paymentTermsLabel: "NET 14",
      taxStatus: "non_pkp",
    });
    expect(nonPkpWithoutNpwp.success).toBe(true);
  });

  it("computes accurate customer transaction summary ignoring cancelled POs and draft/cancelled invoices", () => {
    const summary = computeCustomerTransactionSummary(
      [
        { grandTotal: "500000000.00", status: "completed" },
        { grandTotal: "350000000.00", status: "partial" },
        { grandTotal: "999999999.00", status: "cancelled" },
      ],
      [
        {
          storedStatus: "paid",
          netInvoiceTotal: "500000000.00",
          paidTotal: "500000000.00",
          outstandingAmount: "0.00",
        },
        {
          storedStatus: "partially_paid",
          netInvoiceTotal: "200000000.00",
          paidTotal: "125000000.00",
          outstandingAmount: "75000000.00",
        },
        {
          storedStatus: "draft",
          netInvoiceTotal: "150000000.00",
          paidTotal: "0.00",
          outstandingAmount: "150000000.00",
        },
        {
          storedStatus: "cancelled",
          netInvoiceTotal: "50000000.00",
          paidTotal: "0.00",
          outstandingAmount: "50000000.00",
        },
      ],
    );

    expect(summary.totalSales).toBe("850000000.00");
    expect(summary.totalPoCount).toBe(2);
    expect(summary.totalInvoiceCount).toBe(2);
    expect(summary.totalInvoiced).toBe("700000000.00");
    expect(summary.totalPaid).toBe("625000000.00");
    expect(summary.outstanding).toBe("75000000.00");
  });

  it("blocks warehouse from listing customers and blocks finance from mutating customers", async () => {
    const fakeClient = {} as unknown as SupabaseClient;

    await expect(
      listCustomers(fakeClient, makeSession("warehouse")),
    ).rejects.toThrowError(PermissionDeniedError);

    await expect(
      createCustomer(fakeClient, makeSession("finance"), {
        companyName: "PT Test",
        address: "Jl. Test 123",
        defaultPaymentTermsDays: 30,
        taxStatus: "non_pkp",
      }),
    ).rejects.toThrowError(PermissionDeniedError);
  });

  it("creates customer with auto-generated code, primary PIC, and audit log entry", async () => {
    const auditLogs: unknown[] = [];
    const insertedContacts: unknown[] = [];

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "customers") {
          return {
            select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) {
                return {
                  eq: async () => ({ count: 2, error: null }),
                };
              }
              return {
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              };
            },
            insert: (payload: Record<string, unknown>) => ({
              select: () => ({
                single: async () => ({
                  data: {
                    id: CUSTOMER_ID,
                    company_id: COMPANY_ID,
                    customer_code: payload.customer_code,
                    company_name: payload.company_name,
                    company_type: payload.company_type,
                    address: payload.address,
                    billing_address: null,
                    shipping_address: null,
                    npwp: payload.npwp,
                    nib: null,
                    email: payload.email,
                    phone: null,
                    website: null,
                    default_payment_terms_days: 30,
                    payment_terms_label: "NET 30",
                    tax_status: "pkp",
                    notes: null,
                    archived_at: null,
                    archived_by: null,
                    created_at: "2026-11-29T00:00:00Z",
                    updated_at: "2026-11-29T00:00:00Z",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }

        if (table === "customer_contacts") {
          return {
            insert: async (payload: unknown) => {
              insertedContacts.push(payload);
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
                      actor_name_snapshot: "Sales Rep",
                      actor_role_snapshot: "sales",
                      entity_type: "customer",
                      entity_id: CUSTOMER_ID,
                      entity_number: "CUST-0003",
                      purchase_order_id: null,
                      action: "customer.created",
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

    const created = await createCustomer(mockSupabase, makeSession("sales"), {
      companyName: "PT ABC Indonesia",
      companyType: "PT",
      address: "Jl. Jenderal Sudirman Kav. 50, Jakarta",
      npwp: "01.234.567.8-901.000",
      defaultPaymentTermsDays: 30,
      paymentTermsLabel: "NET 30",
      taxStatus: "pkp",
      primaryPic: {
        name: "Budi Santoso",
        position: "Procurement Head",
        email: "budi@abc.co.id",
        phone: "081234567890",
        isPrimary: true,
      },
    });

    expect(created.customerCode).toBe("CUST-0003");
    expect(created.companyName).toBe("PT ABC Indonesia");
    expect(insertedContacts).toHaveLength(1);
    expect(auditLogs).toHaveLength(1);
  });

  it("blocks editing an archived customer and demotes prior primary PIC when adding a new primary PIC", async () => {
    const mockArchivedClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: CUSTOMER_ID,
                  company_id: COMPANY_ID,
                  customer_code: "CUST-0001",
                  archived_at: "2026-11-28T00:00:00Z",
                },
                error: null,
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    await expect(
      updateCustomer(mockArchivedClient, makeSession("admin"), {
        id: CUSTOMER_ID,
        customerCode: "CUST-0001",
        companyName: "PT Archived",
        companyType: "PT",
        address: "Jl. Test No 10",
        defaultPaymentTermsDays: 30,
        paymentTermsLabel: "NET 30",
        taxStatus: "non_pkp",
      }),
    ).rejects.toThrowError(ValidationError);

    let clearedPriorPrimary = false;
    const mockContactClient = {
      from: vi.fn((table: string) => {
        if (table === "customers") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: CUSTOMER_ID, company_id: COMPANY_ID },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "customer_contacts") {
          return {
            update: (payload: Record<string, unknown>) => {
              if (payload.is_primary === false) clearedPriorPrimary = true;
              return {
                eq: () => ({
                  eq: () => ({
                    eq: async () => ({ error: null }),
                  }),
                }),
              };
            },
            insert: () => ({
              select: () => ({
                single: async () => ({
                  data: {
                    id: "pic-2",
                    company_id: COMPANY_ID,
                    customer_id: CUSTOMER_ID,
                    name: "Siti Rahma",
                    position: "Finance Manager",
                    email: "siti@abc.co.id",
                    phone: "0812000111",
                    is_primary: true,
                    notes: null,
                    is_active: true,
                    created_at: "2026-11-29T00:00:00Z",
                    updated_at: "2026-11-29T00:00:00Z",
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
                    id: "audit-2",
                    company_id: COMPANY_ID,
                    actor_id: "user-1",
                    actor_name_snapshot: "Sales Rep",
                    actor_role_snapshot: "sales",
                    entity_type: "customer_contact",
                    entity_id: "pic-2",
                    entity_number: "Siti Rahma",
                    purchase_order_id: null,
                    action: "customer_contact.created",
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

    const contact = await addCustomerContact(
      mockContactClient,
      makeSession("sales"),
      CUSTOMER_ID,
      {
        name: "Siti Rahma",
        position: "Finance Manager",
        email: "siti@abc.co.id",
        phone: "0812000111",
        isPrimary: true,
      },
    );

    expect(clearedPriorPrimary).toBe(true);
    expect(contact.isPrimary).toBe(true);
  });
});

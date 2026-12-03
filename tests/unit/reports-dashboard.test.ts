import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PermissionDeniedError } from "@/lib/errors/domain-errors";
import {
  getDashboardKpis,
  getFinancialReportsData,
} from "@/services/reports.service";
import type { UserSessionContext } from "@/types/domain";

function makeSession(
  role: "admin" | "sales" | "finance" | "warehouse",
): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: "comp-1",
      fullName: `Test ${role}`,
      email: `${role}@transflow.local`,
      phone: null,
      role,
      isActive: true,
    },
    company: {
      id: "comp-1",
      code: "TF",
      name: "Transflow Corp",
      legalName: "PT Transflow Indonesia",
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
    permissions: new Set(),
  };
}

function createMockSupabase(
  tables: Record<string, unknown[]>,
  onFrom?: (table: string) => void,
) {
  const buildChain = (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      returns: async () => ({
        data: tables[table] ?? [],
        error: null,
      }),
    };
    return chain;
  };

  return {
    from: (table: string) => {
      onFrom?.(table);
      return buildChain(table);
    },
  } as unknown as SupabaseClient;
}

describe("Phase 15 — Reports & Dashboard KPIs", () => {
  it("isolates warehouse Dashboard KPIs from financial tables", async () => {
    const queried = new Set<string>();
    const supabase = createMockSupabase(
      {
        sales_orders: [
          { id: "so-1", status: "confirmed" },
          { id: "so-2", status: "completed" },
        ],
        purchase_requests: [{ id: "pr-1", status: "ordered" }],
        delivery_orders: [
          { id: "sj-1", status: "in_transit" },
          { id: "sj-2", status: "cancelled" },
        ],
        bast: [{ id: "b-1", status: "issued" }],
        delivery_order_items: [
          { delivery_order_id: "sj-1", quantity: "12.00" },
          { delivery_order_id: "sj-2", quantity: "5.00" },
        ],
      },
      (t) => queried.add(t),
    );

    const kpis = await getDashboardKpis(
      supabase,
      makeSession("warehouse"),
      "2026-06-01",
    );

    expect(kpis.pricingVisible).toBe(false);
    expect(kpis.financial).toBeNull();
    expect(kpis.operational).toEqual({
      activeSalesOrders: 1,
      openPurchaseRequests: 1,
      deliveriesInTransit: 1,
      pendingBast: 1,
      deliveredUnitsTotal: "12.00",
    });

    for (const forbidden of [
      "quotations",
      "purchase_orders",
      "invoices",
      "credit_notes",
      "debit_notes",
      "payments",
    ]) {
      expect(queried.has(forbidden)).toBe(false);
    }
  });

  it("computes financial Dashboard KPIs including overdue AR for finance", async () => {
    const supabase = createMockSupabase({
      sales_orders: [],
      purchase_requests: [],
      delivery_orders: [],
      bast: [],
      delivery_order_items: [],
      quotations: [{ id: "q-1", status: "sent" }],
      purchase_orders: [
        { id: "po-1", grand_total: "2000000.00", status: "processing" },
      ],
      invoices: [
        {
          id: "inv-1",
          grand_total: "1110000.00",
          due_date: "2026-05-01",
          status: "issued",
        },
        {
          id: "inv-2",
          grand_total: "500000.00",
          due_date: "2026-06-15",
          status: "issued",
        },
      ],
      credit_notes: [
        { invoice_id: "inv-1", grand_total: "110000.00", status: "issued" },
      ],
      debit_notes: [],
      payments: [
        { invoice_id: "inv-1", amount: "400000.00", status: "confirmed" },
      ],
    });

    const kpis = await getDashboardKpis(
      supabase,
      makeSession("finance"),
      "2026-06-01",
    );

    expect(kpis.pricingVisible).toBe(true);
    expect(kpis.financial).toEqual({
      openQuotationsCount: 1,
      activePoCount: 1,
      totalPoValue: "2000000.00",
      totalInvoiced: "1500000.00",
      totalCollected: "400000.00",
      totalOutstandingAr: "1100000.00",
      overdueInvoicesCount: 1,
      overdueArAmount: "600000.00",
    });
  });

  it("computes AR aging buckets, monthly series, and enforces Admin/Finance access on Reports", async () => {
    const supabase = createMockSupabase({
      purchase_orders: [
        {
          id: "po-1",
          po_number: "PO-2026-0001",
          customer_id: "cust-1",
          po_date: "2026-02-01",
          grand_total: "3000000.00",
          status: "processing",
        },
      ],
      invoices: [
        {
          id: "inv-1",
          invoice_number: "INV-1",
          purchase_order_id: "po-1",
          customer_id: "cust-1",
          invoice_date: "2026-02-05",
          due_date: "2026-02-15", // > 90 days past 2026-06-01
          tax_total: "110000.00",
          grand_total: "1000000.00",
          status: "issued",
        },
        {
          id: "inv-2",
          invoice_number: "INV-2",
          purchase_order_id: "po-1",
          customer_id: "cust-1",
          invoice_date: "2026-05-01",
          due_date: "2026-05-15", // 17 days past 2026-06-01 -> 1_30
          tax_total: "55000.00",
          grand_total: "500000.00",
          status: "issued",
        },
        {
          id: "inv-3",
          invoice_number: "INV-3",
          purchase_order_id: "po-1",
          customer_id: "cust-1",
          invoice_date: "2026-05-25",
          due_date: "2026-06-25", // current
          tax_total: "22000.00",
          grand_total: "200000.00",
          status: "issued",
        },
      ],
      credit_notes: [],
      debit_notes: [],
      payments: [
        {
          invoice_id: "inv-1",
          customer_id: "cust-1",
          payment_date: "2026-03-01",
          amount: "250000.00",
          status: "confirmed",
        },
      ],
      customers: [{ id: "cust-1", company_name: "PT Nusantara Abadi" }],
    });

    const report = await getFinancialReportsData(
      supabase,
      makeSession("admin"),
      { asOfDate: "2026-06-01" },
    );

    expect(report.summary).toMatchObject({
      totalPoValue: "3000000.00",
      totalInvoiced: "1700000.00",
      totalCollected: "250000.00",
      totalOutstandingAr: "1450000.00",
      totalPpnInvoiced: "187000.00",
      collectionRatePct: 15,
    });
    expect(report.agingBuckets).toEqual({
      current: "200000.00",
      days1To30: "500000.00",
      days31To60: "0.00",
      days61To90: "0.00",
      over90: "750000.00",
    });
    expect(report.arAgingRows[0]?.bucket).toBe("over_90");
    expect(report.topCustomers[0]?.customerName).toBe("PT Nusantara Abadi");

    await expect(
      getFinancialReportsData(supabase, makeSession("sales")),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(
      getFinancialReportsData(supabase, makeSession("warehouse")),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

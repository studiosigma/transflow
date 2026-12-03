import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PermissionDeniedError } from "@/lib/errors/domain-errors";
import {
  getTransactionWorkspaceDetail,
  listTransactionWorkspaceSummaries,
} from "@/services/transaction-workspace.service";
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

function createMockSupabase(tables: Record<string, unknown[]>) {
  const buildChain = (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      gte: () => chain,
      lte: () => chain,
      order: () => chain,
      limit: () => chain,
      returns: async () => ({
        data: tables[table] ?? [],
        error: null,
      }),
      maybeSingle: async () => ({
        data: (tables[table] ?? [])[0] ?? null,
        error: null,
      }),
    };
    return chain;
  };

  return {
    from: (table: string) => buildChain(table),
  } as unknown as SupabaseClient;
}

describe("Phase 14 — Transaction Workspace", () => {
  it("lists Transaction Workspace summaries with decimal financial totals and fulfillment %", async () => {
    const supabase = createMockSupabase({
      purchase_orders: [
        {
          id: "po-1",
          company_id: "comp-1",
          po_number: "PO-2026-00100",
          external_po_number: "EXT-100",
          customer_id: "cust-1",
          customer_contact_id: null,
          quotation_id: "qt-1",
          po_date: "2026-05-01",
          expected_delivery_date: null,
          status: "processing",
          currency: "IDR",
          subtotal: "1000000.00",
          discount_amount: "0.00",
          tax_amount: "110000.00",
          grand_total: "1110000.00",
          notes: null,
          created_at: "2026-05-01T08:00:00.000Z",
        },
      ],
      customers: [{ id: "cust-1", company_name: "PT Nusantara Abadi" }],
      purchase_order_items: [
        { id: "poi-1", purchase_order_id: "po-1", quantity: "10.00" },
      ],
      sales_orders: [{ id: "so-1", purchase_order_id: "po-1", status: "confirmed" }],
      purchase_requests: [],
      delivery_orders: [{ id: "sj-1", purchase_order_id: "po-1", status: "delivered" }],
      delivery_order_items: [
        {
          delivery_order_id: "sj-1",
          purchase_order_item_id: "poi-1",
          quantity: "6.00",
        },
      ],
      bast: [{ id: "bast-1", purchase_order_id: "po-1", status: "completed" }],
      proforma_invoices: [],
      invoices: [
        {
          id: "inv-1",
          purchase_order_id: "po-1",
          grand_total: "666000.00",
          status: "issued",
        },
      ],
      tax_invoices: [{ id: "fp-1", purchase_order_id: "po-1", status: "issued" }],
      payments: [
        {
          id: "pay-1",
          purchase_order_id: "po-1",
          amount: "400000.00",
          status: "confirmed",
        },
      ],
      receipts: [{ id: "kw-1", purchase_order_id: "po-1", status: "issued" }],
      documents: [{ id: "doc-1", purchase_order_id: "po-1" }],
    });

    const rows = await listTransactionWorkspaceSummaries(
      supabase,
      makeSession("sales"),
      { search: "EXT-100" },
    );

    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.poNumber).toBe("PO-2026-00100");
    expect(row.customerName).toBe("PT Nusantara Abadi");
    expect(row.poTotal).toBe("1110000.00");
    expect(row.invoicedTotal).toBe("666000.00");
    expect(row.paidTotal).toBe("400000.00");
    expect(row.outstandingTotal).toBe("266000.00");
    expect(row.fulfillmentPct).toBe(60);
    expect(row.counts).toMatchObject({
      hasQuotation: true,
      salesOrders: 1,
      deliveries: 1,
      basts: 1,
      invoices: 1,
      taxInvoices: 1,
      payments: 1,
      receipts: 1,
      documents: 1,
    });
  });

  it("builds full 11-stage Transaction Workspace detail with credit/debit note & payment balances", async () => {
    const supabase = createMockSupabase({
      purchase_orders: [
        {
          id: "po-1",
          company_id: "comp-1",
          po_number: "PO-2026-00100",
          external_po_number: "EXT-100",
          customer_id: "cust-1",
          customer_contact_id: "pic-1",
          quotation_id: "qt-1",
          po_date: "2026-05-01",
          expected_delivery_date: "2026-05-15",
          status: "processing",
          currency: "IDR",
          subtotal: "1000000.00",
          discount_total: "0.00",
          tax_total: "110000.00",
          grand_total: "1110000.00",
          notes: null,
          created_at: "2026-05-01T08:00:00.000Z",
        },
      ],
      purchase_order_items: [
        {
          id: "poi-1",
          purchase_order_id: "po-1",
          line_no: 1,
          sku_snapshot: "SKU-01",
          product_name_snapshot: "ValveDN50",
          unit_snapshot: "pcs",
          quantity: "10.00",
          unit_price: "100000.00",
          line_total: "1000000.00",
        },
      ],
      customers: [
        {
          id: "cust-1",
          customer_code: "CUST-01",
          company_name: "PT Nusantara Abadi",
          npwp: "01.234.567.8-901.000",
        },
      ],
      customer_contacts: [
        {
          id: "pic-1",
          name: "Andi",
          email: "andi@nusantara.co.id",
          phone: "08123",
        },
      ],
      quotations: [
        {
          id: "qt-1",
          quotation_number: "QT-2026-00010",
          quotation_date: "2026-04-20",
          status: "approved",
          grand_total: "1110000.00",
        },
      ],
      sales_orders: [
        {
          id: "so-1",
          so_number: "SO-2026-00100",
          so_date: "2026-05-02",
          status: "confirmed",
          created_at: "2026-05-02T08:00:00.000Z",
        },
      ],
      purchase_requests: [],
      delivery_orders: [
        {
          id: "sj-1",
          sj_number: "SJ-2026-00100",
          delivery_date: "2026-05-03",
          driver_name: "Joko",
          tracking_number: null,
          status: "delivered",
          created_at: "2026-05-03T08:00:00.000Z",
        },
      ],
      delivery_order_items: [
        {
          delivery_order_id: "sj-1",
          purchase_order_item_id: "poi-1",
          quantity: "10.00",
        },
      ],
      bast: [
        {
          id: "bast-1",
          bast_number: "BAST-2026-00100",
          bast_date: "2026-05-04",
          receiver_name: "Budi",
          status: "completed",
          created_at: "2026-05-04T08:00:00.000Z",
        },
      ],
      delivery_receipts: [],
      proforma_invoices: [],
      invoices: [
        {
          id: "inv-1",
          invoice_number: "INV-2026-00100",
          invoice_date: "2026-05-05",
          due_date: "2026-06-04",
          grand_total: "1110000.00",
          status: "issued",
          created_at: "2026-05-05T08:00:00.000Z",
        },
      ],
      credit_notes: [
        {
          id: "cn-1",
          credit_note_number: "CN-2026-00001",
          issue_date: "2026-05-06",
          grand_total: "110000.00",
          status: "issued",
          invoice_id: "inv-1",
          created_at: "2026-05-06T08:00:00.000Z",
        },
      ],
      debit_notes: [],
      tax_invoices: [
        {
          id: "fp-1",
          tax_invoice_number: "010.000-26.00000100",
          tax_invoice_date: "2026-05-05",
          dpp: "1000000.00",
          ppn: "110000.00",
          invoice_id: "inv-1",
          status: "issued",
          created_at: "2026-05-05T09:00:00.000Z",
        },
      ],
      payments: [
        {
          id: "pay-1",
          payment_number: "PAY-2026-00100",
          payment_date: "2026-05-07",
          payment_method: "bank_transfer",
          reference_number: "BCA-7788",
          amount: "1000000.00",
          invoice_id: "inv-1",
          status: "confirmed",
          created_at: "2026-05-07T08:00:00.000Z",
        },
      ],
      receipts: [
        {
          id: "kw-1",
          receipt_number: "KW-2026-00100",
          receipt_date: "2026-05-07",
          amount: "1000000.00",
          payment_id: "pay-1",
          status: "issued",
          created_at: "2026-05-07T08:05:00.000Z",
        },
      ],
      documents: [],
    });

    const detail = await getTransactionWorkspaceDetail(
      supabase,
      makeSession("finance"),
      "po-1",
    );

    expect(detail.stages).toHaveLength(11);
    expect(detail.items[0]).toMatchObject({
      orderedQty: "10.00",
      deliveredQty: "10.00",
      remainingQty: "0.00",
    });
    expect(detail.financialSummary).toMatchObject({
      poTotal: "1110000.00",
      invoicedTotal: "1110000.00",
      creditNoteTotal: "110000.00",
      paidTotal: "1000000.00",
      outstandingBalance: "0.00",
      fulfillmentPct: 100,
    });
    expect(detail.invoices[0]?.balanceDue).toBe("0.00");
    expect(detail.timeline.length).toBeGreaterThanOrEqual(8);
  });

  it("blocks warehouse role from Transaction Workspace (Business Rule 1.4)", async () => {
    const supabase = createMockSupabase({});
    const warehouseSession = makeSession("warehouse");

    await expect(
      listTransactionWorkspaceSummaries(supabase, warehouseSession),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    await expect(
      getTransactionWorkspaceDetail(supabase, warehouseSession, "po-1"),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

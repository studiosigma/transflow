import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listDocumentCenterItems } from "@/services/document-center.service";
import { executeGlobalSearch } from "@/services/global-search.service";
import { createDocumentSignedDownloadUrl } from "@/services/storage.service";
import type { UserSessionContext } from "@/types/domain";

function makeSession(role: "admin" | "sales" | "finance" | "warehouse"): UserSessionContext {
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

type TableHandler = (
  filters: Array<{ op: string; col?: string; val?: unknown }>,
) => unknown[];

function createMockSupabase(
  tables: Record<string, TableHandler>,
  options?: {
    onFrom?: (table: string) => void;
    onSignedUrl?: (path: string, expiresIn: number, opts?: unknown) => void;
  },
) {
  const buildChain = (table: string) => {
    const filters: Array<{ op: string; col?: string; val?: unknown }> = [];
    const chain = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push({ op: "eq", col, val });
        return chain;
      },
      neq: (col: string, val: unknown) => {
        filters.push({ op: "neq", col, val });
        return chain;
      },
      in: (col: string, val: unknown) => {
        filters.push({ op: "in", col, val });
        return chain;
      },
      not: (col: string, op: string, val: unknown) => {
        filters.push({ op: `not:${op}`, col, val });
        return chain;
      },
      is: (col: string, val: unknown) => {
        filters.push({ op: "is", col, val });
        return chain;
      },
      or: (expr: string) => {
        filters.push({ op: "or", val: expr });
        return chain;
      },
      ilike: (col: string, val: unknown) => {
        filters.push({ op: "ilike", col, val });
        return chain;
      },
      gte: (col: string, val: unknown) => {
        filters.push({ op: "gte", col, val });
        return chain;
      },
      lte: (col: string, val: unknown) => {
        filters.push({ op: "lte", col, val });
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      returns: async () => ({
        data: tables[table] ? tables[table](filters) : [],
        error: null,
      }),
      maybeSingle: async () => ({
        data: tables[table] ? (tables[table](filters)[0] ?? null) : null,
        error: null,
      }),
      single: async () => ({
        data: tables[table] ? (tables[table](filters)[0] ?? null) : null,
        error: null,
      }),
    };
    return chain;
  };

  return {
    from: (table: string) => {
      options?.onFrom?.(table);
      return buildChain(table);
    },
    storage: {
      from: () => ({
        createSignedUrl: async (
          path: string,
          expiresIn: number,
          opts?: unknown,
        ) => {
          options?.onSignedUrl?.(path, expiresIn, opts);
          return {
            data: { signedUrl: `https://storage.local/${path}?signed=1` },
            error: null,
          };
        },
      }),
    },
  } as unknown as SupabaseClient;
}

describe("Phase 13 — Document Center & Global Search", () => {
  it("filters Document Center items and isolates financial categories for warehouse", async () => {
    const docRows = [
      {
        id: "doc-sj",
        company_id: "comp-1",
        document_type: "surat_jalan",
        entity_type: "delivery",
        entity_id: "sj-1",
        purchase_order_id: "po-1",
        file_name: "SJ-2026-0001.pdf",
        storage_bucket: "transflow-documents",
        storage_path: "comp-1/sj/SJ-2026-0001.pdf",
        mime_type: "application/pdf",
        file_size: 12000,
        checksum_sha256: null,
        version: 1,
        uploaded_by: "user-1",
        uploaded_at: "2026-05-10T08:00:00.000Z",
        notes: "Signed delivery note",
        is_archived: false,
      },
      {
        id: "doc-inv",
        company_id: "comp-1",
        document_type: "invoice",
        entity_type: "invoice",
        entity_id: "inv-1",
        purchase_order_id: "po-1",
        file_name: "INV-2026-0001.pdf",
        storage_bucket: "transflow-documents",
        storage_path: "comp-1/inv/INV-2026-0001.pdf",
        mime_type: "application/pdf",
        file_size: 15000,
        checksum_sha256: null,
        version: 1,
        uploaded_by: "user-2",
        uploaded_at: "2026-05-11T09:00:00.000Z",
        notes: "Commercial invoice",
        is_archived: false,
      },
    ];

    const supabase = createMockSupabase({
      documents: (filters) => {
        const typeFilter = filters.find(
          (f) => f.op === "eq" && f.col === "document_type",
        )?.val;
        return typeFilter
          ? docRows.filter((r) => r.document_type === typeFilter)
          : docRows;
      },
      purchase_orders: () => [
        {
          id: "po-1",
          po_number: "PO-2026-00125",
          customer_id: "cust-1",
        },
      ],
      customers: () => [{ id: "cust-1", company_name: "PT Nusantara Abadi" }],
      users: () => [
        { id: "user-1", full_name: "Budi Gudang" },
        { id: "user-2", full_name: "Siti Finance" },
      ],
    });

    const financeDocs = await listDocumentCenterItems(
      supabase,
      makeSession("finance"),
      { customerId: "cust-1", search: "INV-2026" },
    );
    expect(financeDocs).toHaveLength(1);
    expect(financeDocs[0]?.fileName).toBe("INV-2026-0001.pdf");
    expect(financeDocs[0]?.poNumber).toBe("PO-2026-00125");
    expect(financeDocs[0]?.customerName).toBe("PT Nusantara Abadi");

    const warehouseDocs = await listDocumentCenterItems(
      supabase,
      makeSession("warehouse"),
    );
    expect(warehouseDocs.map((d) => d.documentType)).toEqual(["surat_jalan"]);
    expect(warehouseDocs[0]?.customerName).toBeNull();

    const warehouseBlockedFilter = await listDocumentCenterItems(
      supabase,
      makeSession("warehouse"),
      { documentType: "faktur_pajak" },
    );
    expect(warehouseBlockedFilter).toEqual([]);
  });

  it("creates inline preview signed URLs without download disposition when inlinePreview is true", async () => {
    const signedSpy = vi.fn();
    const supabase = createMockSupabase(
      {
        documents: () => [
          {
            id: "doc-1",
            company_id: "comp-1",
            document_type: "surat_jalan",
            entity_type: "delivery",
            entity_id: "sj-1",
            purchase_order_id: "po-1",
            file_name: "SJ-2026-0001.pdf",
            storage_bucket: "transflow-documents",
            storage_path: "comp-1/sj/SJ-2026-0001.pdf",
            mime_type: "application/pdf",
            file_size: 12000,
            checksum_sha256: null,
            version: 1,
            uploaded_by: "user-1",
            uploaded_at: "2026-05-10T08:00:00.000Z",
            notes: null,
            is_archived: false,
          },
        ],
      },
      { onSignedUrl: signedSpy },
    );

    const preview = await createDocumentSignedDownloadUrl(
      supabase,
      supabase,
      makeSession("warehouse"),
      "doc-1",
      120,
      { inlinePreview: true },
    );
    expect(preview.url).toContain("SJ-2026-0001.pdf");
    expect(signedSpy).toHaveBeenLastCalledWith(
      "comp-1/sj/SJ-2026-0001.pdf",
      120,
      undefined,
    );

    await createDocumentSignedDownloadUrl(
      supabase,
      supabase,
      makeSession("warehouse"),
      "doc-1",
      120,
    );
    expect(signedSpy).toHaveBeenLastCalledWith(
      "comp-1/sj/SJ-2026-0001.pdf",
      120,
      { download: "SJ-2026-0001.pdf" },
    );
  });

  it("returns connected QT -> PO -> SO -> SJ -> BAST -> INV -> FP -> PAY -> KW chain in global search", async () => {
    const supabase = createMockSupabase({
      purchase_orders: () => [
        {
          id: "po-125",
          po_number: "PO-2026-00125",
          external_po_number: "CUST-PO-889",
          customer_id: "cust-1",
          quotation_id: "qt-1",
          status: "completed",
        },
      ],
      customers: () => [{ id: "cust-1", company_name: "PT Nusantara Abadi", code: "CUST-01" }],
      quotations: () => [
        { id: "qt-1", quote_number: "QT-2026-00040", status: "approved" },
      ],
      sales_orders: () => [
        {
          id: "so-1",
          so_number: "SO-2026-00125",
          purchase_order_id: "po-125",
          status: "completed",
        },
      ],
      purchase_requests: () => [],
      delivery_orders: () => [
        {
          id: "sj-1",
          sj_number: "SJ-2026-00125",
          purchase_order_id: "po-125",
          tracking_number: null,
          status: "delivered",
        },
      ],
      bast: () => [
        {
          id: "bast-1",
          bast_number: "BAST-2026-00125",
          purchase_order_id: "po-125",
          receiver_name: "Budi",
          status: "completed",
        },
      ],
      invoices: () => [
        {
          id: "inv-1",
          invoice_number: "INV-2026-00125",
          purchase_order_id: "po-125",
          status: "paid",
        },
      ],
      tax_invoices: () => [
        {
          id: "fp-1",
          faktur_pajak_number: "010.000-26.00000125",
          invoice_id: "inv-1",
          purchase_order_id: "po-125",
          status: "issued",
        },
      ],
      payments: () => [
        {
          id: "pay-1",
          payment_number: "PAY-2026-00125",
          reference_number: "TRF-BCA-991",
          invoice_id: "inv-1",
          purchase_order_id: "po-125",
          status: "confirmed",
        },
      ],
      receipts: () => [
        {
          id: "kw-1",
          receipt_number: "KW-2026-00125",
          payment_id: "pay-1",
          invoice_id: "inv-1",
          purchase_order_id: "po-125",
          status: "issued",
        },
      ],
      products: () => [],
      customer_contacts: () => [],
    });

    const result = await executeGlobalSearch(
      supabase,
      makeSession("sales"),
      "PO-2026-00125",
    );

    expect(result.transactionTrees).toHaveLength(1);
    const tree = result.transactionTrees[0];
    expect(tree?.poNumber).toBe("PO-2026-00125");
    expect(tree?.customerName).toBe("PT Nusantara Abadi");
    expect(tree?.nodes.map((n) => n.label)).toEqual([
      "Quotation",
      "PO",
      "SO",
      "SJ",
      "BAST",
      "Invoice",
      "Faktur Pajak",
      "Payment",
      "Kwitansi",
    ]);
  });

  it("isolates warehouse global search from financial and customer tables", async () => {
    const queriedTables = new Set<string>();
    const supabase = createMockSupabase(
      {
        v_warehouse_po_items: () => [
          {
            purchase_order_id: "po-125",
            po_number: "PO-2026-00125",
            external_po_number: "CUST-PO-889",
            po_status: "processing",
          },
        ],
        sales_orders: () => [
          {
            id: "so-1",
            so_number: "SO-2026-00125",
            purchase_order_id: "po-125",
            status: "confirmed",
          },
        ],
        delivery_orders: () => [
          {
            id: "sj-1",
            sj_number: "SJ-2026-00125",
            purchase_order_id: "po-125",
            tracking_number: null,
            status: "in_transit",
          },
        ],
        bast: () => [],
        purchase_requests: () => [],
        products: () => [],
      },
      {
        onFrom: (table) => queriedTables.add(table),
      },
    );

    const result = await executeGlobalSearch(
      supabase,
      makeSession("warehouse"),
      "PO-2026-00125",
    );

    expect(result.transactionTrees).toHaveLength(1);
    expect(result.transactionTrees[0]?.nodes.map((n) => n.label)).toEqual([
      "SO",
      "SJ",
    ]);
    expect(queriedTables.has("v_warehouse_po_items")).toBe(true);
    for (const forbidden of [
      "purchase_orders",
      "quotations",
      "invoices",
      "tax_invoices",
      "payments",
      "receipts",
      "customers",
      "customer_contacts",
    ]) {
      expect(queriedTables.has(forbidden)).toBe(false);
    }
  });
});

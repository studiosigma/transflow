import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DocumentStateError,
  PermissionDeniedError,
} from "@/lib/errors/domain-errors";
import {
  confirmOcrImportJob,
  createAndExtractOcrJob,
  extractStructuredDocumentData,
  rejectOcrImportJob,
} from "@/services/ocr-import.service";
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

describe("Phase 17 — AI / OCR Document Import Staging", () => {
  it("extracts structured Customer PO and Faktur Pajak fields deterministically", () => {
    const poResult = extractStructuredDocumentData(
      "customer_po",
      [
        "PO No: CUST-PO-2026-889",
        "Date: 2026-05-20",
        "Customer: PT Nusantara Abadi",
        "SKU-01 | Ball Valve DN50 | 10 | pcs | 250000",
        "SKU-02 | Gasket Flange | 20 | pcs | 50000",
      ].join("\n"),
    );

    expect(poResult.normalizedPayload).toMatchObject({
      kind: "customer_po",
      externalPoNumber: "CUST-PO-2026-889",
      poDate: "2026-05-20",
      customerNameHint: "PT Nusantara Abadi",
    });
    if (poResult.normalizedPayload.kind === "customer_po") {
      expect(poResult.normalizedPayload.items).toHaveLength(2);
      expect(poResult.normalizedPayload.items[0]).toMatchObject({
        skuHint: "SKU-01",
        description: "Ball Valve DN50",
        quantity: "10.00",
        unitPrice: "250000.00",
      });
    }

    const taxResult = extractStructuredDocumentData(
      "tax_invoice",
      [
        "Faktur Pajak 010.000-26.00000125",
        "Tanggal: 2026-05-21",
        "NPWP: 01.234.567.8-901.000",
        "DPP: Rp 1.000.000",
        "PPN: Rp 110.000",
      ].join("\n"),
    );

    expect(taxResult.normalizedPayload).toMatchObject({
      kind: "tax_invoice",
      taxInvoiceNumber: "010.000-26.00000125",
      taxInvoiceDate: "2026-05-21",
      npwp: "01.234.567.8-901.000",
      dppAmount: "1000000.00",
      ppnAmount: "110000.00",
    });
  });

  it("stages OCR job without writing to purchase_orders and supports rejection", async () => {
    const insertedTables: string[] = [];
    const jobRow = {
      id: "11111111-1111-4111-8111-111111111111",
      company_id: "comp-1",
      document_id: "22222222-2222-4222-8222-222222222222",
      target_entity_type: "customer_po",
      status: "extracted",
      raw_extraction: {},
      normalized_payload: null,
      confidence_scores: { overall: 0.9, header: 1, items: 0.85 },
      error_message: null,
      reviewed_by: null,
      reviewed_at: null,
      imported_entity_id: null,
      created_by: "user-1",
      created_at: "2026-05-20T08:00:00.000Z",
      updated_at: "2026-05-20T08:00:00.000Z",
    };

    const buildChain = (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        insert: (payload: Record<string, unknown>) => {
          insertedTables.push(table);
          if (table === "ocr_import_jobs") {
            Object.assign(jobRow, payload);
          }
          return chain;
        },
        update: (payload: Record<string, unknown>) => {
          if (table === "ocr_import_jobs") {
            Object.assign(jobRow, payload);
          }
          return chain;
        },
        single: async () => ({
          data: table === "ocr_import_jobs" ? jobRow : { id: "aud-1" },
          error: null,
        }),
        maybeSingle: async () => ({
          data: table === "ocr_import_jobs" ? jobRow : null,
          error: null,
        }),
      };
      return chain;
    };

    const supabase = {
      from: (table: string) => buildChain(table),
    } as unknown as SupabaseClient;

    const staged = await createAndExtractOcrJob(
      supabase,
      supabase,
      makeSession("sales"),
      {
        targetEntityType: "customer_po",
        documentId: "22222222-2222-4222-8222-222222222222",
        rawText: "PO No: CUST-PO-88\nSKU-01 | Valve | 5 | pcs | 100000",
      },
    );

    expect(staged.status).toBe("extracted");
    expect(insertedTables).toContain("ocr_import_jobs");
    expect(insertedTables).not.toContain("purchase_orders");
    expect(insertedTables).not.toContain("tax_invoices");

    const rejected = await rejectOcrImportJob(supabase, makeSession("sales"), {
      jobId: jobRow.id,
      reason: "Unreadable scan",
    });
    expect(rejected.status).toBe("rejected");

    await expect(
      confirmOcrImportJob(supabase, makeSession("sales"), {
        jobId: jobRow.id,
        customerId: "33333333-3333-4333-8333-333333333333",
        externalPoNumber: "CUST-PO-88",
        poDate: "2026-05-20",
        items: [
          {
            productName: "Valve",
            unit: "pcs",
            quantity: "5",
            unitPrice: "100000",
          },
        ],
      }),
    ).rejects.toBeInstanceOf(DocumentStateError);
  });

  it("blocks warehouse role from OCR import staging (Business Rule 1.4)", async () => {
    const supabase = {} as SupabaseClient;
    await expect(
      createAndExtractOcrJob(supabase, supabase, makeSession("warehouse"), {
        targetEntityType: "customer_po",
        documentId: "22222222-2222-4222-8222-222222222222",
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

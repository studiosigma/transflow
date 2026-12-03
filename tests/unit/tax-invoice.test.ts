import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  cancelTaxInvoice,
  evaluateTaxInvoiceMismatch,
  listTaxInvoices,
  uploadAndLinkTaxInvoice,
} from "@/services/tax-invoice.service";
import type {
  InvoiceStatus,
  TaxInvoiceStatus,
  UserRole,
  UserSessionContext,
} from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const PO_ID = "44444444-4444-4444-8444-444444444444";
const INVOICE_ID = "88888888-8888-4888-8888-888888888888";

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

interface MockTaxRow {
  id: string;
  company_id: string;
  purchase_order_id: string;
  invoice_id: string;
  tax_invoice_number: string;
  tax_invoice_date: string;
  dpp: string | number;
  ppn: string | number;
  tax_rate_percent: string | number;
  document_id: string | null;
  status: TaxInvoiceStatus;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

function makeTaxInvoiceMock(options: {
  invoiceStatus?: InvoiceStatus;
  invoiceTaxBase?: number;
  invoiceTaxTotal?: number;
} = {}) {
  let docSeq = 0;
  const documents: Record<string, unknown>[] = [];
  const taxInvoices: MockTaxRow[] = [];
  const auditLogs: Record<string, unknown>[] = [];

  const invoiceRow = {
    id: INVOICE_ID,
    invoice_number: "INV-2026-00001",
    purchase_order_id: PO_ID,
    customer_id: CUSTOMER_ID,
    tax_base: options.invoiceTaxBase ?? 100_000_000,
    tax_total: options.invoiceTaxTotal ?? 11_000_000,
    status: options.invoiceStatus ?? ("issued" as InvoiceStatus),
  };

  const client = {
    from: vi.fn((table: string) => {
      if (table === "invoices") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: invoiceRow, error: null }),
              }),
              in: () => ({
                returns: async () => ({ data: [invoiceRow], error: null }),
              }),
            }),
          }),
        };
      }

      if (table === "purchase_orders") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                returns: async () => ({
                  data: [
                    {
                      id: PO_ID,
                      po_number: "PO-2026-00001",
                      external_po_number: null,
                    },
                  ],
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
                  data: [
                    {
                      id: CUSTOMER_ID,
                      company_name: "PT ABC Indonesia",
                      customer_code: "CUST-001",
                      npwp: "01.234.567.8-999.000",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "documents") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                eq: () => ({
                  returns: async () => ({ data: documents, error: null }),
                }),
              }),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                docSeq += 1;
                const doc = {
                  id: `dddddddd-dddd-4ddd-8ddd-${String(docSeq).padStart(12, "0")}`,
                  ...payload,
                  uploaded_at: "2026-11-30T09:00:00.000Z",
                  is_archived: false,
                };
                documents.push(doc);
                return { data: doc, error: null };
              },
            }),
          }),
        };
      }

      if (table === "tax_invoices") {
        return {
          select: () => {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: (col: string, val: unknown) => {
                filters[col] = val;
                return chain;
              },
              neq: (col: string, val: unknown) => {
                filters[`neq_${col}`] = val;
                return chain;
              },
              order: () => chain,
              maybeSingle: async () => ({
                data:
                  taxInvoices.find((t) => t.id === filters.id) ?? null,
                error: null,
              }),
              returns: async () => {
                const filtered = taxInvoices.filter((t) => {
                  if (
                    filters.tax_invoice_number &&
                    t.tax_invoice_number !== filters.tax_invoice_number
                  ) {
                    return false;
                  }
                  if (filters.invoice_id && t.invoice_id !== filters.invoice_id) {
                    return false;
                  }
                  if (filters.status && t.status !== filters.status) {
                    return false;
                  }
                  if (
                    filters.neq_status &&
                    t.status === filters.neq_status
                  ) {
                    return false;
                  }
                  return true;
                });
                return { data: filtered, error: null };
              },
            };
            return chain;
          },
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockTaxRow = {
                  id: String(payload.id),
                  company_id: String(payload.company_id),
                  purchase_order_id: String(payload.purchase_order_id),
                  invoice_id: String(payload.invoice_id),
                  tax_invoice_number: String(payload.tax_invoice_number),
                  tax_invoice_date: String(payload.tax_invoice_date),
                  dpp: String(payload.dpp),
                  ppn: String(payload.ppn),
                  tax_rate_percent: String(payload.tax_rate_percent),
                  document_id: (payload.document_id as string | null) ?? null,
                  status: payload.status as TaxInvoiceStatus,
                  notes: (payload.notes as string | null) ?? null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-30T09:00:00.000Z",
                  updated_at: "2026-11-30T09:00:00.000Z",
                };
                taxInvoices.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_c1: string, idVal: string) => ({
              eq: () => {
                const apply = () => {
                  const idx = taxInvoices.findIndex((t) => t.id === idVal);
                  if (idx === -1) return null;
                  const updated = {
                    ...taxInvoices[idx]!,
                    ...payload,
                  } as MockTaxRow;
                  taxInvoices[idx] = updated;
                  return updated;
                };
                return {
                  select: () => ({
                    single: async () => ({ data: apply(), error: null }),
                  }),
                  then: (cb: (res: { error: null }) => unknown) => {
                    apply();
                    return Promise.resolve({ error: null }).then(cb);
                  },
                };
              },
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
                    created_at: "2026-11-30T09:00:00.000Z",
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

  const adminStorageClient = {
    storage: {
      from: () => ({
        upload: vi.fn(async () => ({ error: null })),
        remove: vi.fn(async () => ({ error: null })),
      }),
    },
  } as unknown as SupabaseClient;

  return {
    client,
    adminStorageClient,
    getDocuments: () => documents,
    getTaxInvoices: () => taxInvoices,
    getAuditLogs: () => auditLogs,
  };
}

describe("Phase 11 — Faktur Pajak Upload, Linking & DPP/PPN Mismatch Engine", () => {
  it("evaluates MM-TAX-01 with Rp 1 rounding tolerance cleanly", () => {
    const exactMatch = evaluateTaxInvoiceMismatch({
      invoiceTaxBase: "100000000.00",
      invoiceTaxTotal: "11000000.00",
      dpp: "100000000.00",
      ppn: "11000000.00",
    });
    expect(exactMatch.hasMismatch).toBe(false);

    const withinTolerance = evaluateTaxInvoiceMismatch({
      invoiceTaxBase: "100000000.00",
      invoiceTaxTotal: "11000000.00",
      dpp: "100000001.00",
      ppn: "10999999.20",
    });
    expect(withinTolerance.hasMismatch).toBe(false);

    const mismatch = evaluateTaxInvoiceMismatch({
      invoiceTaxBase: "100000000.00",
      invoiceTaxTotal: "11000000.00",
      dpp: "95000000.00",
      ppn: "10450000.00",
    });
    expect(mismatch.hasMismatch).toBe(true);
    expect(mismatch.dppDiff).toBe("-5000000.00");
    expect(mismatch.ppnDiff).toBe("-550000.00");
    expect(mismatch.message).toMatch(/MM-TAX-01|Nilai DPP\/PPN pada Faktur Pajak/);
  });

  it("uploads Faktur Pajak PDF to Document Center, links to Invoice, and triggers mismatch flag on DPP discrepancy", async () => {
    const mock = makeTaxInvoiceMock({
      invoiceStatus: "issued",
      invoiceTaxBase: 100_000_000,
      invoiceTaxTotal: 11_000_000,
    });
    const finance = makeSession("finance");

    // Matched Faktur Pajak
    const fp1 = await uploadAndLinkTaxInvoice(
      mock.client,
      mock.adminStorageClient,
      finance,
      {
        invoiceId: INVOICE_ID,
        taxInvoiceNumber: "010.001-26.00000001",
        taxInvoiceDate: "2026-11-30",
        dpp: 100_000_000,
        ppn: 11_000_000,
        taxRatePercent: 11,
      },
      {
        fileName: "fp-001.pdf",
        mimeType: "application/pdf",
        fileBytes: new Uint8Array([1, 2, 3, 4]),
      },
    );
    expect(fp1.documentId).not.toBeNull();
    expect(fp1.mismatch.hasMismatch).toBe(false);
    expect(mock.getDocuments()[0]?.document_type).toBe("faktur_pajak");

    // Duplicate NSFP blocked
    await expect(
      uploadAndLinkTaxInvoice(
        mock.client,
        mock.adminStorageClient,
        finance,
        {
          invoiceId: INVOICE_ID,
          taxInvoiceNumber: "010.001-26.00000001",
          taxInvoiceDate: "2026-11-30",
          dpp: 100_000_000,
          ppn: 11_000_000,
        },
        {
          fileName: "dup.pdf",
          mimeType: "application/pdf",
          fileBytes: new Uint8Array([1, 2, 3]),
        },
      ),
    ).rejects.toThrowError(ValidationError);

    // Replacement (011.xxx) with discrepant DPP -> marks fp1 replaced & flags mismatch!
    const fp2 = await uploadAndLinkTaxInvoice(
      mock.client,
      mock.adminStorageClient,
      finance,
      {
        invoiceId: INVOICE_ID,
        taxInvoiceNumber: "011.001-26.00000001",
        taxInvoiceDate: "2026-11-30",
        dpp: 90_000_000,
        ppn: 9_900_000,
        replaceExistingActive: true,
      },
      {
        fileName: "fp-pengganti.pdf",
        mimeType: "application/pdf",
        fileBytes: new Uint8Array([5, 6, 7]),
      },
    );
    expect(fp2.status).toBe("active");
    expect(fp2.mismatch.hasMismatch).toBe(true);
    expect(mock.getTaxInvoices()[0]?.status).toBe("replaced");
    expect(
      mock.getAuditLogs().some((a) => a.action === "tax_invoice.replaced"),
    ).toBe(true);
  });

  it("blocks draft invoices and enforces RBAC against Sales upload & Warehouse isolation", async () => {
    const draftInvMock = makeTaxInvoiceMock({ invoiceStatus: "draft" });
    await expect(
      uploadAndLinkTaxInvoice(
        draftInvMock.client,
        draftInvMock.adminStorageClient,
        makeSession("finance"),
        {
          invoiceId: INVOICE_ID,
          taxInvoiceNumber: "010.001-26.00000009",
          taxInvoiceDate: "2026-11-30",
          dpp: 10_000_000,
          ppn: 1_100_000,
        },
        {
          fileName: "fp.pdf",
          mimeType: "application/pdf",
          fileBytes: new Uint8Array([1, 2, 3]),
        },
      ),
    ).rejects.toThrowError(DocumentStateError);

    const activeMock = makeTaxInvoiceMock({ invoiceStatus: "issued" });
    // Sales lacks tax_invoice.manage
    await expect(
      uploadAndLinkTaxInvoice(
        activeMock.client,
        activeMock.adminStorageClient,
        makeSession("sales"),
        {
          invoiceId: INVOICE_ID,
          taxInvoiceNumber: "010.001-26.00000010",
          taxInvoiceDate: "2026-11-30",
          dpp: 100_000_000,
          ppn: 11_000_000,
        },
        {
          fileName: "fp.pdf",
          mimeType: "application/pdf",
          fileBytes: new Uint8Array([1, 2, 3]),
        },
      ),
    ).rejects.toThrowError(PermissionDeniedError);

    // Warehouse blocked even from listing Faktur Pajak
    await expect(
      listTaxInvoices(activeMock.client, makeSession("warehouse")),
    ).rejects.toThrowError(PermissionDeniedError);

    // Finance upload + cancel works cleanly
    const uploaded = await uploadAndLinkTaxInvoice(
      activeMock.client,
      activeMock.adminStorageClient,
      makeSession("finance"),
      {
        invoiceId: INVOICE_ID,
        taxInvoiceNumber: "010.001-26.00000011",
        taxInvoiceDate: "2026-11-30",
        dpp: 100_000_000,
        ppn: 11_000_000,
      },
      {
        fileName: "fp-valid.pdf",
        mimeType: "application/pdf",
        fileBytes: new Uint8Array([1, 2, 3]),
      },
    );
    const cancelled = await cancelTaxInvoice(
      activeMock.client,
      makeSession("finance"),
      {
        taxInvoiceId: uploaded.id,
        reason: "Voided in e-Faktur portal due to customer NPWP correction",
      },
    );
    expect(cancelled.status).toBe("cancelled");
  });
});

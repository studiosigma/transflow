import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  assertPaymentTransition,
  recordPayment,
  transitionPaymentStatus,
} from "@/services/payment.service";
import { cancelReceipt, issueKwitansiForPayment } from "@/services/receipt.service";
import type {
  InvoiceStatus,
  PaymentStatus,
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

interface MockPay {
  id: string;
  company_id: string;
  payment_number: string;
  purchase_order_id: string;
  invoice_id: string;
  customer_id: string;
  payment_date: string;
  amount: string | number;
  currency: string;
  payment_method: string;
  bank_name: string | null;
  bank_account: string | null;
  reference_number: string | null;
  attachment_document_id: string | null;
  status: PaymentStatus;
  notes: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface MockReceipt {
  id: string;
  company_id: string;
  receipt_number: string;
  payment_id: string;
  invoice_id: string;
  purchase_order_id: string;
  customer_id: string;
  receipt_date: string;
  amount: string | number;
  amount_in_words: string;
  payment_purpose: string;
  issuer_name: string | null;
  issuer_position: string | null;
  document_id: string | null;
  status: "issued" | "cancelled";
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

function makePaymentMock(options: {
  invoiceTotal?: number;
  dueDate?: string;
  invoiceStatus?: InvoiceStatus;
} = {}) {
  let paySeq = 0;
  let kwSeq = 0;
  const payments: MockPay[] = [];
  const receipts: MockReceipt[] = [];
  const auditLogs: Record<string, unknown>[] = [];
  const invoice = {
    id: INVOICE_ID,
    invoice_number: "INV-2026-00001",
    purchase_order_id: PO_ID,
    customer_id: CUSTOMER_ID,
    currency: "IDR",
    grand_total: options.invoiceTotal ?? 100_000_000,
    due_date: options.dueDate ?? "2099-12-31",
    status: (options.invoiceStatus ?? "issued") as InvoiceStatus,
  };

  const client = {
    rpc: vi.fn(async (_fn: string, params: { p_sequence_type: string }) => {
      if (params.p_sequence_type === "PAY") {
        paySeq += 1;
        return { data: `PAY-2026-${String(paySeq).padStart(5, "0")}`, error: null };
      }
      kwSeq += 1;
      return { data: `KW-2026-${String(kwSeq).padStart(5, "0")}`, error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === "invoices") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: invoice, error: null }),
              }),
            }),
          }),
          update: (patch: { status?: InvoiceStatus }) => ({
            eq: () => ({
              eq: async () => {
                if (patch.status) invoice.status = patch.status;
                return { error: null };
              },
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
                  data: { id: PO_ID, po_number: "PO-2026-00001" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "credit_notes" || table === "debit_notes") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: () => ({
                  returns: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "payments") {
        return {
          select: () => {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: (c: string, v: unknown) => {
                filters[c] = v;
                return chain;
              },
              returns: async () => ({
                data: payments.filter(
                  (p) =>
                    (!filters.status || p.status === filters.status) &&
                    (!filters.invoice_id || p.invoice_id === filters.invoice_id),
                ),
                error: null,
              }),
              maybeSingle: async () => ({
                data: payments.find((p) => p.id === filters.id) ?? null,
                error: null,
              }),
            };
            return chain;
          },
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockPay = {
                  id: `99999999-9999-4999-8999-${String(payments.length + 1).padStart(12, "0")}`,
                  company_id: String(payload.company_id),
                  payment_number: String(payload.payment_number),
                  purchase_order_id: String(payload.purchase_order_id),
                  invoice_id: String(payload.invoice_id),
                  customer_id: String(payload.customer_id),
                  payment_date: String(payload.payment_date),
                  amount: String(payload.amount),
                  currency: String(payload.currency),
                  payment_method: String(payload.payment_method),
                  bank_name: (payload.bank_name as string | null) ?? null,
                  bank_account: (payload.bank_account as string | null) ?? null,
                  reference_number:
                    (payload.reference_number as string | null) ?? null,
                  attachment_document_id: null,
                  status: payload.status as PaymentStatus,
                  notes: (payload.notes as string | null) ?? null,
                  confirmed_at: (payload.confirmed_at as string | null) ?? null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-30T10:00:00.000Z",
                  updated_at: "2026-11-30T10:00:00.000Z",
                };
                payments.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: (_c: string, id: string) => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    const idx = payments.findIndex((p) => p.id === id);
                    const updated = {
                      ...payments[idx]!,
                      ...patch,
                    } as MockPay;
                    payments[idx] = updated;
                    return { data: updated, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }

      if (table === "receipts") {
        return {
          select: (_cols?: string, opts?: { head?: boolean }) => {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: (c: string, v: unknown) => {
                filters[c] = v;
                return chain;
              },
              neq: (c: string, v: unknown) => {
                filters[`neq_${c}`] = v;
                return chain;
              },
              returns: async () => ({
                data: receipts.filter(
                  (r) =>
                    (!filters.payment_id || r.payment_id === filters.payment_id) &&
                    (!filters.neq_status || r.status !== filters.neq_status),
                ),
                error: null,
              }),
              maybeSingle: async () => ({
                data: receipts.find((r) => r.id === filters.id) ?? null,
                error: null,
              }),
              then: (cb: (r: { count: number; error: null }) => unknown) => {
                if (!opts?.head) return Promise.resolve(undefined).then(cb as never);
                const count = receipts.filter(
                  (r) =>
                    r.payment_id === filters.payment_id &&
                    r.status === filters.status,
                ).length;
                return Promise.resolve({ count, error: null }).then(cb);
              },
            };
            return chain;
          },
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockReceipt = {
                  id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(receipts.length + 1).padStart(12, "0")}`,
                  company_id: String(payload.company_id),
                  receipt_number: String(payload.receipt_number),
                  payment_id: String(payload.payment_id),
                  invoice_id: String(payload.invoice_id),
                  purchase_order_id: String(payload.purchase_order_id),
                  customer_id: String(payload.customer_id),
                  receipt_date: String(payload.receipt_date),
                  amount: String(payload.amount),
                  amount_in_words: String(payload.amount_in_words),
                  payment_purpose: String(payload.payment_purpose),
                  issuer_name: (payload.issuer_name as string | null) ?? null,
                  issuer_position:
                    (payload.issuer_position as string | null) ?? null,
                  document_id: null,
                  status: "issued",
                  notes: null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-30T10:00:00.000Z",
                  updated_at: "2026-11-30T10:00:00.000Z",
                };
                receipts.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: (_c: string, id: string) => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    const idx = receipts.findIndex((r) => r.id === id);
                    const updated = {
                      ...receipts[idx]!,
                      ...patch,
                    } as MockReceipt;
                    receipts[idx] = updated;
                    return { data: updated, error: null };
                  },
                }),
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
                    created_at: "2026-11-30T10:00:00.000Z",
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
    invoice,
    payments,
    receipts,
    getAuditLogs: () => auditLogs,
  };
}

describe("Phase 12 — Payment, Settlement & Kwitansi", () => {
  it("settles Invoice 100jt -> Pay 50jt (Partially Paid, Outstanding 50jt) -> Pay 50jt (Paid, Outstanding 0)", async () => {
    const mock = makePaymentMock({ invoiceTotal: 100_000_000 });
    const finance = makeSession("finance");

    const p1 = await recordPayment(mock.client, finance, {
      invoiceId: INVOICE_ID,
      paymentDate: "2026-11-30",
      amount: 50_000_000,
      initialStatus: "confirmed",
    });
    expect(p1.paymentNumber).toBe("PAY-2026-00001");
    expect(mock.invoice.status).toBe("partially_paid");

    const p2 = await recordPayment(mock.client, finance, {
      invoiceId: INVOICE_ID,
      paymentDate: "2026-12-01",
      amount: 50_000_000,
      initialStatus: "confirmed",
    });
    expect(p2.paymentNumber).toBe("PAY-2026-00002");
    expect(mock.invoice.status).toBe("paid");

    // Further payment is rejected: nothing outstanding
    await expect(
      recordPayment(mock.client, finance, {
        invoiceId: INVOICE_ID,
        paymentDate: "2026-12-02",
        amount: 1,
        initialStatus: "confirmed",
      }),
    ).rejects.toThrowError(ValidationError);
  });

  it("blocks overpayment and enforces RBAC (sales cannot record, warehouse blocked)", async () => {
    const mock = makePaymentMock({ invoiceTotal: 10_000_000 });

    await expect(
      recordPayment(mock.client, makeSession("finance"), {
        invoiceId: INVOICE_ID,
        paymentDate: "2026-11-30",
        amount: 10_000_001,
        initialStatus: "confirmed",
      }),
    ).rejects.toThrowError(/exceeds remaining Invoice outstanding/);

    await expect(
      recordPayment(mock.client, makeSession("sales"), {
        invoiceId: INVOICE_ID,
        paymentDate: "2026-11-30",
        amount: 1_000_000,
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    await expect(
      recordPayment(mock.client, makeSession("warehouse"), {
        invoiceId: INVOICE_ID,
        paymentDate: "2026-11-30",
        amount: 1_000_000,
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    const draftMock = makePaymentMock({ invoiceStatus: "draft" });
    await expect(
      recordPayment(draftMock.client, makeSession("finance"), {
        invoiceId: INVOICE_ID,
        paymentDate: "2026-11-30",
        amount: 1_000_000,
      }),
    ).rejects.toThrowError(DocumentStateError);
  });

  it("marks past-due unpaid balance overdue, and pending payments only count once confirmed", async () => {
    const mock = makePaymentMock({
      invoiceTotal: 20_000_000,
      dueDate: "2026-01-01",
    });
    const finance = makeSession("finance");

    const pending = await recordPayment(mock.client, finance, {
      invoiceId: INVOICE_ID,
      paymentDate: "2026-11-30",
      amount: 5_000_000,
      initialStatus: "pending",
      paymentMethod: "giro",
    });
    // pending payment does not change status
    expect(mock.invoice.status).toBe("issued");

    await transitionPaymentStatus(mock.client, finance, {
      paymentId: pending.id,
      nextStatus: "confirmed",
    });
    // due 2026-01-01 < payment date with outstanding > 0 => overdue
    expect(mock.invoice.status).toBe("overdue");

    expect(() => assertPaymentTransition("reversed", "confirmed")).toThrowError(
      DocumentStateError,
    );
  });

  it("issues Kwitansi with Terbilang, blocks duplicates, and requires cancelling KW before reversing payment", async () => {
    const mock = makePaymentMock({ invoiceTotal: 100_000_000 });
    const finance = makeSession("finance");

    const pay = await recordPayment(mock.client, finance, {
      invoiceId: INVOICE_ID,
      paymentDate: "2026-11-30",
      amount: 50_000_000,
      initialStatus: "confirmed",
      autoIssueKwitansi: true,
    });
    expect(pay.activeReceiptNumber).toBe("KW-2026-00001");
    expect(mock.receipts[0]?.amount_in_words).toBe("Lima Puluh Juta Rupiah");

    // Duplicate active Kwitansi for same payment blocked
    await expect(
      issueKwitansiForPayment(mock.client, finance, { paymentId: pay.id }),
    ).rejects.toThrowError(/already exists/);

    // Reversal blocked while Kwitansi is active
    await expect(
      transitionPaymentStatus(mock.client, finance, {
        paymentId: pay.id,
        nextStatus: "reversed",
        reason: "Bank returned the transfer",
      }),
    ).rejects.toThrowError(DocumentStateError);

    await cancelReceipt(mock.client, finance, {
      receiptId: mock.receipts[0]!.id,
      reason: "Issued with wrong payer details",
    });

    await transitionPaymentStatus(mock.client, finance, {
      paymentId: pay.id,
      nextStatus: "reversed",
      reason: "Bank returned the transfer",
    });
    // reversal restores full outstanding => back to issued
    expect(mock.invoice.status).toBe("issued");
  });
});

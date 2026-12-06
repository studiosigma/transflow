import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DocumentStateError,
  ImmutableDocumentError,
  PermissionDeniedError,
  QuantityExceededError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  createCreditNote,
  createDebitNote,
} from "@/services/adjustment-note.service";
import {
  computeInvoicePph23,
  createInvoice,
  getInvoiceDetail,
  reissueCancelledInvoice,
  transitionInvoiceStatus,
  updateInvoiceDraft,
} from "@/services/invoice.service";
import {
  convertProformaToInvoice,
  createProformaInvoice,
} from "@/services/proforma.service";
import type {
  AdjustmentNoteStatus,
  DiscountType,
  InvoiceStatus,
  ProformaStatus,
  UserRole,
  UserSessionContext,
} from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const PO_ID = "44444444-4444-4444-8444-444444444444";
const PO_ITEM_ID = "55555555-5555-4555-8555-555555555555";
const SJ_ID = "66666666-6666-4666-8666-666666666661";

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

interface MockInvRow {
  id: string;
  company_id: string;
  invoice_number: string;
  purchase_order_id: string;
  sales_order_id: string | null;
  delivery_order_id: string | null;
  bast_id: string | null;
  proforma_invoice_id: string | null;
  reissued_from_invoice_id: string | null;
  customer_id: string;
  customer_contact_id: string | null;
  invoice_date: string;
  due_date: string;
  payment_terms_label: string;
  payment_terms_days: number;
  currency: string;
  subtotal: string | number;
  discount_type: DiscountType;
  discount_value: string | number;
  discount_total: string | number;
  tax_base: string | number;
  tax_total: string | number;
  grand_total: string | number;
  status: InvoiceStatus;
  is_override: boolean;
  override_reason: string | null;
  override_approved_by: string | null;
  issued_at: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface MockInvItemRow {
  id: string;
  company_id: string;
  invoice_id: string;
  purchase_order_item_id: string | null;
  delivery_order_item_id: string | null;
  bast_item_id: string | null;
  proforma_invoice_item_id: string | null;
  line_no: number;
  product_id: string | null;
  sku_snapshot: string;
  product_name_snapshot: string;
  description_snapshot: string | null;
  unit_snapshot: string;
  quantity: string | number;
  unit_price: string | number;
  cost_price_snapshot: string | number;
  discount_type: DiscountType;
  discount_value: string | number;
  discount_amount: string | number;
  tax_rate_id: string | null;
  tax_rate_percent: string | number;
  tax_amount: string | number;
  line_subtotal: string | number;
  line_total: string | number;
  notes: string | null;
}

interface MockProformaRow {
  id: string;
  company_id: string;
  proforma_number: string;
  purchase_order_id: string;
  sales_order_id: string | null;
  customer_id: string;
  issue_date: string;
  due_date: string;
  payment_terms_label: string;
  currency: string;
  subtotal: string | number;
  discount_type: DiscountType;
  discount_value: string | number;
  discount_total: string | number;
  tax_base: string | number;
  tax_total: string | number;
  grand_total: string | number;
  status: ProformaStatus;
  converted_invoice_id: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface MockAdjRow {
  id: string;
  company_id: string;
  credit_note_number?: string;
  debit_note_number?: string;
  purchase_order_id: string;
  invoice_id: string;
  customer_id: string;
  issue_date: string;
  reason: string;
  currency: string;
  subtotal: string | number;
  tax_base: string | number;
  tax_total: string | number;
  grand_total: string | number;
  status: AdjustmentNoteStatus;
  applied_at: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
}

function makePhase10Mock(options: {
  poOrderedQty?: number;
  deliveredQty?: number;
  poUnitPrice?: number;
  allowOverInvoiceWithOverride?: boolean;
  confirmedPaymentCount?: number;
  activeTaxInvoiceCount?: number;
} = {}) {
  let invSeq = 0;
  let piSeq = 0;
  let cnSeq = 0;
  let dnSeq = 0;

  const poQty = options.poOrderedQty ?? 10;
  const poPrice = options.poUnitPrice ?? 10_000_000;
  const delQty = options.deliveredQty ?? 8;

  const po = {
    id: PO_ID,
    po_number: "PO-2026-00001",
    external_po_number: "EXT-INV-10",
    customer_id: CUSTOMER_ID,
    customer_contact_id: null,
    payment_terms_label: "NET 30",
    payment_terms_days: 30,
    currency: "IDR",
    discount_type: "none" as DiscountType,
    discount_value: 0,
    grand_total: poQty * poPrice,
    status: "partial",
  };

  const poItems = [
    {
      id: PO_ITEM_ID,
      line_no: 1,
      product_id: PRODUCT_ID,
      sku_snapshot: "SRV-ENT-NODE",
      product_name_snapshot: "Enterprise Rack Server",
      description_snapshot: null,
      unit_snapshot: "unit",
      item_type_snapshot: "goods",
      quantity: poQty,
      unit_price: poPrice,
      cost_price_snapshot: 7_500_000,
      discount_type: "none" as DiscountType,
      discount_value: 0,
      tax_rate_id: null,
      tax_rate_percent: 0,
    },
  ];

  const deliveryOrders =
    delQty > 0 ? [{ id: SJ_ID, status: "delivered" }] : [];
  const deliveryOrderItems =
    delQty > 0
      ? [
          {
            delivery_order_id: SJ_ID,
            purchase_order_item_id: PO_ITEM_ID,
            quantity: delQty,
          },
        ]
      : [];

  const invoices: MockInvRow[] = [];
  const invoiceItems: MockInvItemRow[] = [];
  const proformas: MockProformaRow[] = [];
  const proformaItems: Record<string, unknown>[] = [];
  const creditNotes: MockAdjRow[] = [];
  const debitNotes: MockAdjRow[] = [];
  const auditLogs: Record<string, unknown>[] = [];

  const client = {
    rpc: vi.fn(async (_fn: string, params: { p_sequence_type: string }) => {
      if (params.p_sequence_type === "INV") {
        invSeq += 1;
        return {
          data: `INV-2026-${String(invSeq).padStart(5, "0")}`,
          error: null,
        };
      }
      if (params.p_sequence_type === "PI") {
        piSeq += 1;
        return {
          data: `PI-2026-${String(piSeq).padStart(5, "0")}`,
          error: null,
        };
      }
      if (params.p_sequence_type === "CN") {
        cnSeq += 1;
        return {
          data: `CN-2026-${String(cnSeq).padStart(5, "0")}`,
          error: null,
        };
      }
      dnSeq += 1;
      return {
        data: `DN-2026-${String(dnSeq).padStart(5, "0")}`,
        error: null,
      };
    }),
    from: vi.fn((table: string) => {
      if (table === "purchase_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: po, error: null }),
              }),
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
                returns: async () => ({ data: poItems, error: null }),
              }),
            }),
          }),
        };
      }

      if (table === "delivery_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: () => ({
                  returns: async () => ({ data: deliveryOrders, error: null }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "delivery_order_items") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                returns: async () => ({ data: deliveryOrderItems, error: null }),
              }),
            }),
          }),
        };
      }

      if (table === "bast") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: () => ({
                  returns: async () => ({ data: [], error: null }),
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
                  require_delivery_before_invoice: true,
                  allow_over_invoice_with_override:
                    options.allowOverInvoiceWithOverride ?? true,
                  tax_calculation_mode: "line_sum",
                  default_tax_rate_id: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "tax_rates") {
        return {
          select: () => ({
            eq: () => ({
              returns: async () => ({ data: [], error: null }),
              in: () => ({
                returns: async () => ({ data: [], error: null }),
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
                    address: "Jl. Sudirman 1",
                    billing_address: "Jl. Sudirman 1",
                    npwp: "01.234.567.8-999.000",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "invoices") {
        return {
          select: () => ({
            eq: (_c1: string, v1: string) => ({
              eq: (_c2: string, v2: string) => ({
                maybeSingle: async () => {
                  const found = invoices.find((i) => i.id === v1 || i.id === v2);
                  return { data: found ?? null, error: null };
                },
                neq: (_c3: string, neqVal: string) => ({
                  returns: async () => ({
                    data: invoices.filter((i) => i.status !== neqVal),
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockInvRow = {
                  id: `88888888-8888-4888-8888-${String(invoices.length + 1).padStart(12, "0")}`,
                  company_id: String(payload.company_id),
                  invoice_number: String(payload.invoice_number),
                  purchase_order_id: String(payload.purchase_order_id),
                  sales_order_id:
                    (payload.sales_order_id as string | null) ?? null,
                  delivery_order_id:
                    (payload.delivery_order_id as string | null) ?? null,
                  bast_id: (payload.bast_id as string | null) ?? null,
                  proforma_invoice_id:
                    (payload.proforma_invoice_id as string | null) ?? null,
                  reissued_from_invoice_id:
                    (payload.reissued_from_invoice_id as string | null) ?? null,
                  customer_id: String(payload.customer_id),
                  customer_contact_id:
                    (payload.customer_contact_id as string | null) ?? null,
                  invoice_date: String(payload.invoice_date),
                  due_date: String(payload.due_date),
                  payment_terms_label: String(payload.payment_terms_label),
                  payment_terms_days: Number(payload.payment_terms_days),
                  currency: String(payload.currency),
                  subtotal: String(payload.subtotal),
                  discount_type: payload.discount_type as DiscountType,
                  discount_value: String(payload.discount_value),
                  discount_total: String(payload.discount_total),
                  tax_base: String(payload.tax_base),
                  tax_total: String(payload.tax_total),
                  grand_total: String(payload.grand_total),
                  status: payload.status as InvoiceStatus,
                  is_override: Boolean(payload.is_override),
                  override_reason:
                    (payload.override_reason as string | null) ?? null,
                  override_approved_by:
                    (payload.override_approved_by as string | null) ?? null,
                  issued_at: (payload.issued_at as string | null) ?? null,
                  notes: (payload.notes as string | null) ?? null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-30T08:00:00.000Z",
                  updated_at: "2026-11-30T08:00:00.000Z",
                };
                invoices.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_c1: string, idVal: string) => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    const idx = invoices.findIndex((i) => i.id === idVal);
                    if (idx === -1) return { data: null, error: null };
                    const updated = {
                      ...invoices[idx]!,
                      ...payload,
                    } as MockInvRow;
                    invoices[idx] = updated;
                    return { data: updated, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }

      if (table === "invoice_items") {
        return {
          select: () => ({
            eq: (_c1: string, val1: string) => ({
              eq: () => ({
                order: () => ({
                  returns: async () => ({
                    data: invoiceItems.filter((i) => i.invoice_id === val1),
                    error: null,
                  }),
                }),
                returns: async () => ({
                  data: invoiceItems.filter((i) => i.invoice_id === val1),
                  error: null,
                }),
              }),
              in: (_c2: string, invIds: string[]) => ({
                returns: async () => ({
                  data: invoiceItems.filter((i) => invIds.includes(i.invoice_id)),
                  error: null,
                }),
              }),
            }),
          }),
          insert: async (rows: Omit<MockInvItemRow, "id">[]) => {
            for (const r of rows) {
              invoiceItems.push({
                ...r,
                id: `77777777-7777-4777-8777-${String(invoiceItems.length + 1).padStart(12, "0")}`,
              });
            }
            return { error: null };
          },
        };
      }

      if (table === "proforma_invoices") {
        return {
          select: () => ({
            eq: (_c1: string, v1: string) => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: proformas.find((p) => p.id === v1) ?? null,
                  error: null,
                }),
              }),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockProformaRow = {
                  id: `99999999-9999-4999-8999-${String(proformas.length + 1).padStart(12, "0")}`,
                  company_id: String(payload.company_id),
                  proforma_number: String(payload.proforma_number),
                  purchase_order_id: String(payload.purchase_order_id),
                  sales_order_id:
                    (payload.sales_order_id as string | null) ?? null,
                  customer_id: String(payload.customer_id),
                  issue_date: String(payload.issue_date),
                  due_date: String(payload.due_date),
                  payment_terms_label: String(payload.payment_terms_label),
                  currency: String(payload.currency),
                  subtotal: String(payload.subtotal),
                  discount_type: payload.discount_type as DiscountType,
                  discount_value: String(payload.discount_value),
                  discount_total: String(payload.discount_total),
                  tax_base: String(payload.tax_base),
                  tax_total: String(payload.tax_total),
                  grand_total: String(payload.grand_total),
                  status: payload.status as ProformaStatus,
                  converted_invoice_id: null,
                  notes: (payload.notes as string | null) ?? null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-30T08:00:00.000Z",
                  updated_at: "2026-11-30T08:00:00.000Z",
                };
                proformas.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_c1: string, idVal: string) => ({
              eq: () => {
                const idx = proformas.findIndex((p) => p.id === idVal);
                let updated: MockProformaRow | null = null;
                if (idx !== -1) {
                  updated = {
                    ...proformas[idx]!,
                    ...payload,
                  } as MockProformaRow;
                  proformas[idx] = updated;
                }
                return {
                  then: (
                    resolve: (val: { error: null }) => void,
                  ) => resolve({ error: null }),
                  select: () => ({
                    single: async () => ({ data: updated, error: null }),
                  }),
                };
              },
            }),
          }),
        };
      }

      if (table === "proforma_invoice_items") {
        return {
          select: () => ({
            eq: (_c1: string, piId: string) => ({
              eq: () => ({
                order: () => ({
                  returns: async () => ({
                    data: proformaItems.filter(
                      (i) => i.proforma_invoice_id === piId,
                    ),
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          insert: async (rows: Record<string, unknown>[]) => {
            for (const r of rows) {
              proformaItems.push({
                ...r,
                id: `77777777-7777-4777-9777-${String(proformaItems.length + 1).padStart(12, "0")}`,
              });
            }
            return { error: null };
          },
        };
      }

      if (table === "credit_notes" || table === "debit_notes") {
        const store = table === "credit_notes" ? creditNotes : debitNotes;
        const headSelectChain = () => ({
          eq: () => ({
            eq: () => ({
              in: async () => ({ count: store.length, error: null }),
            }),
          }),
        });
        return {
          select: (_cols?: string, opts?: { head?: boolean }) => {
            if (opts?.head) return headSelectChain();
            return {
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    returns: async () => ({ data: store, error: null }),
                  }),
                  in: () => ({
                    returns: async () => ({
                      data: store.filter(
                        (s) => s.status === "issued" || s.status === "applied",
                      ),
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          },
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const row: MockAdjRow = {
                  id: `aaaa-${table}-${store.length + 1}`,
                  company_id: String(payload.company_id),
                  credit_note_number: payload.credit_note_number as string | undefined,
                  debit_note_number: payload.debit_note_number as string | undefined,
                  purchase_order_id: String(payload.purchase_order_id),
                  invoice_id: String(payload.invoice_id),
                  customer_id: String(payload.customer_id),
                  issue_date: String(payload.issue_date),
                  reason: String(payload.reason),
                  currency: String(payload.currency),
                  subtotal: String(payload.subtotal),
                  tax_base: String(payload.tax_base),
                  tax_total: String(payload.tax_total),
                  grand_total: String(payload.grand_total),
                  status: payload.status as AdjustmentNoteStatus,
                  applied_at: (payload.applied_at as string | null) ?? null,
                  notes: (payload.notes as string | null) ?? null,
                  cancelled_at: null,
                  cancellation_reason: null,
                  created_at: "2026-11-30T08:00:00.000Z",
                };
                store.push(row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_c1: string, idVal: string) => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    const idx = store.findIndex((r) => r.id === idVal);
                    if (idx === -1) {
                      return { data: null, error: { message: "Not found" } };
                    }
                    const updated = {
                      ...store[idx]!,
                      ...payload,
                    } as MockAdjRow;
                    store[idx] = updated;
                    return { data: updated, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }

      if (table === "credit_note_items" || table === "debit_note_items") {
        return {
          insert: async () => ({ error: null }),
        };
      }

      if (table === "payments") {
        return {
          select: (_cols?: string, opts?: { head?: boolean }) => {
            if (opts?.head) {
              return {
                eq: () => ({
                  eq: () => ({
                    eq: async () => ({
                      count: options.confirmedPaymentCount ?? 0,
                      error: null,
                    }),
                  }),
                }),
              };
            }
            return {
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    returns: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            };
          },
        };
      }

      if (table === "tax_invoices") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: async () => ({
                  count: options.activeTaxInvoiceCount ?? 0,
                  error: null,
                }),
                order: () => ({
                  order: () => ({
                    returns: async () => ({ data: [], error: null }),
                  }),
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
                    created_at: "2026-11-30T08:00:00.000Z",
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
    getInvoices: () => invoices,
    getProformas: () => proformas,
    getAuditLogs: () => auditLogs,
  };
}

describe("Phase 10 — Proforma, Invoice Validation, Immutability, CN/DN & Mismatches", () => {
  it("blocks over-invoicing (PO 10, Delivered 8 -> Invoice 10 rejected) and logs authorized override with MM-QTY-01 mismatch", async () => {
    const mock = makePhase10Mock({ poOrderedQty: 10, deliveredQty: 8 });
    const sales = makeSession("sales");
    const finance = makeSession("finance");

    // 1. Default validation strictly rejects Invoice 10 when only 8 delivered
    await expect(
      createInvoice(mock.client, sales, {
        purchaseOrderId: PO_ID,
        invoiceDate: "2026-11-30",
        initialStatus: "issued",
        items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 10 }],
      }),
    ).rejects.toThrowError(
      /Quantity invoice melebihi quantity yang tersedia berdasarkan transaksi/,
    );

    // Explicitly verify QuantityExceededError class
    await expect(
      createInvoice(mock.client, finance, {
        purchaseOrderId: PO_ID,
        invoiceDate: "2026-11-30",
        initialStatus: "draft",
        items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 10 }],
      }),
    ).rejects.toThrowError(QuantityExceededError);

    // 2. Sales lacks `invoice.override_qty`
    await expect(
      createInvoice(mock.client, sales, {
        purchaseOrderId: PO_ID,
        invoiceDate: "2026-11-30",
        initialStatus: "issued",
        isOverride: true,
        overrideReason: "Sales trying pre-delivery billing",
        items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 10 }],
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // 3. Disabled policy blocks even Admin/Finance override
    const blockedPolicyMock = makePhase10Mock({
      poOrderedQty: 10,
      deliveredQty: 8,
      allowOverInvoiceWithOverride: false,
    });
    await expect(
      createInvoice(blockedPolicyMock.client, finance, {
        purchaseOrderId: PO_ID,
        invoiceDate: "2026-11-30",
        initialStatus: "issued",
        isOverride: true,
        overrideReason: "Policy disallows pre-delivery billing",
        items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 10 }],
      }),
    ).rejects.toThrowError(ValidationError);

    // 4. Finance with valid override + reason succeeds & triggers audit log + MM-QTY-01 mismatch alert
    const inv = await createInvoice(mock.client, finance, {
      purchaseOrderId: PO_ID,
      invoiceDate: "2026-11-30",
      initialStatus: "issued",
      isOverride: true,
      overrideReason: "Progress milestone 100% approved by Finance Director",
      items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 10 }],
    });
    expect(inv.invoiceNumber).toBe("INV-2026-00001");
    expect(inv.isOverride).toBe(true);

    const audit = mock
      .getAuditLogs()
      .find((a) => a.action === "invoice.created_with_override");
    expect(audit).toBeDefined();
    expect(audit?.reason).toBe(
      "Progress milestone 100% approved by Finance Director",
    );

    const detail = await getInvoiceDetail(mock.client, finance, inv.id);
    expect(detail.mismatches.some((m) => m.code === "MM-QTY-01")).toBe(true);
  });

  it("enforces PO snapshot unit price lock, invoice.override_price permission, and MM-PRICE-01 / MM-VAL-01 alerts", async () => {
    const mock = makePhase10Mock({
      poOrderedQty: 10,
      deliveredQty: 10,
      poUnitPrice: 10_000_000,
    });
    const sales = makeSession("sales");
    const finance = makeSession("finance");

    // Sales cannot override PO snapshot unitPrice
    await expect(
      createInvoice(mock.client, sales, {
        purchaseOrderId: PO_ID,
        invoiceDate: "2026-11-30",
        initialStatus: "issued",
        isOverride: true,
        overrideReason: "Arbitrary markup",
        items: [
          { purchaseOrderItemId: PO_ITEM_ID, quantity: 5, unitPrice: 11_000_000 },
        ],
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // Finance with `invoice.override_price` succeeds -> MM-PRICE-01 & MM-VAL-01 fired when exceeding PO grand total
    const priceOverridden = await createInvoice(mock.client, finance, {
      purchaseOrderId: PO_ID,
      invoiceDate: "2026-11-30",
      initialStatus: "issued",
      isOverride: true,
      overrideReason: "FX surcharge addendum per customer letter",
      items: [
        { purchaseOrderItemId: PO_ITEM_ID, quantity: 10, unitPrice: 11_000_000 },
      ],
    });
    expect(priceOverridden.grandTotal).toBe("110000000.00");

    const detail = await getInvoiceDetail(
      mock.client,
      finance,
      priceOverridden.id,
    );
    expect(detail.mismatches.some((m) => m.code === "MM-PRICE-01")).toBe(true);
    expect(detail.mismatches.some((m) => m.code === "MM-VAL-01")).toBe(true);
  });

  it("enforces issued invoice immutability, cancel guardrails, reissue flow, and Proforma -> Invoice conversion", async () => {
    const mock = makePhase10Mock({ poOrderedQty: 10, deliveredQty: 10 });
    const finance = makeSession("finance");
    const admin = makeSession("admin");

    // Proforma flow: create issued -> convert to draft Invoice
    const pi = await createProformaInvoice(mock.client, finance, {
      purchaseOrderId: PO_ID,
      issueDate: "2026-11-28",
      dueDate: "2026-12-05",
      initialStatus: "issued",
      items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 5 }],
    });
    expect(pi.proformaNumber).toBe("PI-2026-00001");

    const draftFromPi = await convertProformaToInvoice(mock.client, finance, {
      proformaId: pi.id,
      invoiceDate: "2026-11-30",
      initialStatus: "draft",
    });
    expect(draftFromPi.proformaInvoiceId).toBe(pi.id);
    expect(mock.getProformas()[0]?.status).toBe("converted");

    // Issue draft -> immutable against direct edits
    const issued = await transitionInvoiceStatus(mock.client, finance, {
      invoiceId: draftFromPi.id,
      nextStatus: "issued",
    });
    expect(issued.status).toBe("issued");

    await expect(
      updateInvoiceDraft(mock.client, admin, {
        invoiceId: issued.id,
        purchaseOrderId: PO_ID,
        invoiceDate: "2026-11-30",
        initialStatus: "issued",
        items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 2 }],
      }),
    ).rejects.toThrowError(ImmutableDocumentError);

    // Non-admin cannot cancel finalized invoice
    await expect(
      transitionInvoiceStatus(mock.client, finance, {
        invoiceId: issued.id,
        nextStatus: "cancelled",
        reason: "Finance attempting final cancel",
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // Payment blocks even Admin cancel
    const paidMock = makePhase10Mock({
      poOrderedQty: 10,
      deliveredQty: 10,
      confirmedPaymentCount: 1,
    });
    const invWithPay = await createInvoice(paidMock.client, admin, {
      purchaseOrderId: PO_ID,
      invoiceDate: "2026-11-30",
      initialStatus: "issued",
      items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 5 }],
    });
    await expect(
      transitionInvoiceStatus(paidMock.client, admin, {
        invoiceId: invWithPay.id,
        nextStatus: "cancelled",
        reason: "Attempting cancel while payment confirmed",
      }),
    ).rejects.toThrowError(DocumentStateError);

    // Clean Admin cancel + Reissue replacement draft
    await transitionInvoiceStatus(mock.client, admin, {
      invoiceId: issued.id,
      nextStatus: "cancelled",
      reason: "Wrong NPWP billing entity",
    });
    const reissued = await reissueCancelledInvoice(
      mock.client,
      finance,
      issued.id,
      "2026-11-30",
    );
    expect(reissued.reissuedFromInvoiceId).toBe(issued.id);
    expect(reissued.status).toBe("draft");
  });

  it("calculates net collectible after Credit Note & Debit Note, blocks negative net, and blocks Warehouse role", async () => {
    const mock = makePhase10Mock({
      poOrderedQty: 10,
      deliveredQty: 10,
      poUnitPrice: 10_000_000,
    });
    const finance = makeSession("finance");
    const warehouse = makeSession("warehouse");

    // Warehouse completely blocked from billing module
    await expect(
      createInvoice(mock.client, warehouse, {
        purchaseOrderId: PO_ID,
        invoiceDate: "2026-11-30",
        initialStatus: "issued",
        items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 10 }],
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    // Issue Invoice for Rp 100.000.000
    const inv = await createInvoice(mock.client, finance, {
      purchaseOrderId: PO_ID,
      invoiceDate: "2026-11-30",
      initialStatus: "issued",
      items: [{ purchaseOrderItemId: PO_ITEM_ID, quantity: 10 }],
    });
    expect(inv.grandTotal).toBe("100000000.00");

    // Issue Credit Note -Rp 10.000.000
    const cn = await createCreditNote(mock.client, finance, {
      invoiceId: inv.id,
      issueDate: "2026-11-30",
      reason: "Returned 1 damaged unit",
      initialStatus: "applied",
      items: [
        {
          skuSnapshot: "SRV-ENT-NODE",
          productNameSnapshot: "Enterprise Rack Server",
          unitSnapshot: "unit",
          quantity: 1,
          unitPrice: 10_000_000,
        },
      ],
    });
    expect(cn.noteNumber).toBe("CN-2026-00001");

    // Issue Debit Note +Rp 2.500.000
    const dn = await createDebitNote(mock.client, finance, {
      invoiceId: inv.id,
      issueDate: "2026-11-30",
      reason: "Additional rack cabling surcharge",
      initialStatus: "applied",
      items: [
        {
          skuSnapshot: "CBL-ADD",
          productNameSnapshot: "Rack Cabling Surcharge",
          unitSnapshot: "lot",
          quantity: 1,
          unitPrice: 2_500_000,
        },
      ],
    });
    expect(dn.noteNumber).toBe("DN-2026-00001");

    const detail = await getInvoiceDetail(mock.client, finance, inv.id);
    expect(detail.invoice.grandTotal).toBe("100000000.00");
    expect(detail.invoice.creditNoteTotal).toBe("10000000.00");
    expect(detail.invoice.debitNoteTotal).toBe("2500000.00");
    expect(detail.invoice.netInvoiceTotal).toBe("92500000.00");
    expect(detail.invoice.outstandingAmount).toBe("92500000.00");

    // Credit Note reducing Net Invoice Total below zero -> blocked
    await expect(
      createCreditNote(mock.client, finance, {
        invoiceId: inv.id,
        issueDate: "2026-11-30",
        reason: "Excessive credit note exceeding remaining collectible",
        initialStatus: "applied",
        items: [
          {
            skuSnapshot: "SRV-ENT-NODE",
            productNameSnapshot: "Enterprise Rack Server",
            unitSnapshot: "unit",
            quantity: 1,
            unitPrice: 95_000_000,
          },
        ],
      }),
    ).rejects.toThrowError(/cannot reduce Net Invoice Total below zero/);
  });

  it("computes PPh 23 (2%) from DPP or explicit service amount and guards against exceeding grand total", () => {
    expect(computeInvoicePph23("10000000.00", "11100000.00", 0)).toEqual({
      pph23RatePercent: "0.00",
      pph23Amount: "0.00",
    });

    expect(computeInvoicePph23("10000000.00", "11100000.00", 2)).toEqual({
      pph23RatePercent: "2.00",
      pph23Amount: "200000.00",
    });

    expect(
      computeInvoicePph23("10000000.00", "11100000.00", 2, 120000),
    ).toEqual({
      pph23RatePercent: "2.00",
      pph23Amount: "120000.00",
    });

    expect(() =>
      computeInvoicePph23("10000000.00", "11100000.00", 2, 12_000_000),
    ).toThrowError(ValidationError);
  });
});

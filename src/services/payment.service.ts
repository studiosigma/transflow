import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import { assertPermission, assertRoleOrPermission } from "@/lib/auth/permissions";
import {
  calculateInvoiceFinancials,
  formatCurrency,
  roundMoney,
  toDecimal,
} from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  paymentRecordSchema,
  paymentStatusTransitionSchema,
} from "@/lib/validators/payment";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import { issueKwitansiForPayment } from "@/services/receipt.service";
import { mapDocumentRow, uploadDocumentRecord } from "@/services/storage.service";
import type {
  InvoiceStatus,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  StoredDocumentMetadata,
  UserSessionContext,
} from "@/types/domain";

const PAYMENT_ALLOWED_TRANSITIONS: Record<
  PaymentStatus,
  readonly PaymentStatus[]
> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["reversed"],
  reversed: [],
  cancelled: [],
};

const SETTLEABLE_INVOICE_STATUSES = new Set<InvoiceStatus>([
  "issued",
  "partially_paid",
  "paid",
  "overdue",
]);

export function assertPaymentTransition(
  currentStatus: PaymentStatus,
  nextStatus: PaymentStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Payment is already in '${currentStatus}' status.`,
    );
  }
  const allowed = PAYMENT_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Payment from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

interface RawPaymentRow {
  id: string;
  company_id: string;
  payment_number: string;
  purchase_order_id: string;
  invoice_id: string;
  customer_id: string;
  payment_date: string;
  amount: string | number;
  currency: string;
  payment_method: PaymentMethod;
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

function mapPaymentRow(
  row: RawPaymentRow,
  poMap: Map<string, { po_number: string; external_po_number: string | null }>,
  invMap: Map<string, string>,
  custMap: Map<string, { company_name: string; customer_code: string }>,
  docMap: Map<string, StoredDocumentMetadata>,
  receiptByPayMap: Map<string, { id: string; receipt_number: string }>,
): PaymentRecord {
  const po = poMap.get(row.purchase_order_id);
  const cust = custMap.get(row.customer_id);
  const receipt = receiptByPayMap.get(row.id);
  return {
    id: row.id,
    companyId: row.company_id,
    paymentNumber: row.payment_number,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    invoiceId: row.invoice_id,
    invoiceNumber: invMap.get(row.invoice_id) ?? "",
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    paymentDate: row.payment_date,
    amount: roundMoney(row.amount, "payment_amount").toFixed(2),
    currency: row.currency,
    paymentMethod: row.payment_method,
    bankName: row.bank_name,
    bankAccount: row.bank_account,
    referenceNumber: row.reference_number,
    attachmentDocumentId: row.attachment_document_id,
    attachmentDocument: row.attachment_document_id
      ? (docMap.get(row.attachment_document_id) ?? null)
      : null,
    status: row.status,
    notes: row.notes,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    activeReceiptId: receipt?.id ?? null,
    activeReceiptNumber: receipt?.receipt_number ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function computeAndOptionallySyncInvoiceStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  invoiceId: string,
  options: {
    excludePaymentId?: string;
    applyDbSync?: boolean;
    triggerPaymentNumber?: string;
    asOfDate?: string;
  } = {},
) {
  const [invRes, cnRes, dnRes, payRes] = await Promise.all([
    supabase
      .from("invoices")
      .select(
        "id, invoice_number, purchase_order_id, customer_id, currency, grand_total, due_date, status",
      )
      .eq("id", invoiceId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        invoice_number: string;
        purchase_order_id: string;
        customer_id: string;
        currency: string;
        grand_total: string | number;
        due_date: string;
        status: InvoiceStatus;
      }>(),
    supabase
      .from("credit_notes")
      .select("grand_total, status")
      .eq("company_id", session.company.id)
      .eq("invoice_id", invoiceId)
      .in("status", ["issued", "applied"])
      .returns<{ grand_total: string | number }[]>(),
    supabase
      .from("debit_notes")
      .select("grand_total, status")
      .eq("company_id", session.company.id)
      .eq("invoice_id", invoiceId)
      .in("status", ["issued", "applied"])
      .returns<{ grand_total: string | number }[]>(),
    supabase
      .from("payments")
      .select("id, amount")
      .eq("company_id", session.company.id)
      .eq("invoice_id", invoiceId)
      .eq("status", "confirmed")
      .returns<{ id: string; amount: string | number }[]>(),
  ]);

  if (invRes.error || !invRes.data) {
    throw new NotFoundError("Target Invoice not found.");
  }

  const invoice = invRes.data;
  const cnTotal = (cnRes.data ?? []).reduce(
    (acc, c) => acc.add(toDecimal(c.grand_total, "cn")),
    new Decimal(0),
  );
  const dnTotal = (dnRes.data ?? []).reduce(
    (acc, d) => acc.add(toDecimal(d.grand_total, "dn")),
    new Decimal(0),
  );
  const paidTotal = (payRes.data ?? [])
    .filter((p) => !options.excludePaymentId || p.id !== options.excludePaymentId)
    .reduce((acc, p) => acc.add(toDecimal(p.amount, "pay")), new Decimal(0));

  const financials = calculateInvoiceFinancials({
    originalTotal: invoice.grand_total,
    creditNoteTotal: cnTotal,
    debitNoteTotal: dnTotal,
    paidTotal,
    dueDate: invoice.due_date,
    currentStatus: invoice.status,
    asOfDate: options.asOfDate,
  });

  if (
    options.applyDbSync &&
    SETTLEABLE_INVOICE_STATUSES.has(invoice.status) &&
    financials.effectiveStatus !== invoice.status
  ) {
    await supabase
      .from("invoices")
      .update({
        status: financials.effectiveStatus,
        updated_by: session.user.id,
      })
      .eq("id", invoice.id)
      .eq("company_id", session.company.id);

    await recordAuditLog(supabase, session, {
      entityType: "invoice",
      entityId: invoice.id,
      entityNumber: invoice.invoice_number,
      purchaseOrderId: invoice.purchase_order_id,
      action: `invoice.status_${financials.effectiveStatus}`,
      oldValues: { status: invoice.status },
      newValues: {
        status: financials.effectiveStatus,
        paidTotal: financials.paidTotal,
        outstandingAmount: financials.outstandingAmount,
      },
      reason: options.triggerPaymentNumber
        ? `Settlement updated via ${options.triggerPaymentNumber}`
        : null,
    });
  }

  return { invoice, financials };
}

export interface ListPaymentsOptions {
  invoiceId?: string;
  purchaseOrderId?: string;
  status?: PaymentStatus;
  search?: string;
}

export async function listPayments(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListPaymentsOptions = {},
): Promise<PaymentRecord[]> {
  assertRoleOrPermission(
    session,
    ["admin", "sales", "finance"],
    ["payment.view", "payment.manage", "receipt.manage"],
  );

  let query = supabase
    .from("payments")
    .select("*")
    .eq("company_id", session.company.id);

  if (options.invoiceId) query = query.eq("invoice_id", options.invoiceId);
  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.status) query = query.eq("status", options.status);

  const { data: rows, error } = await query
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .returns<RawPaymentRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load payments: ${error.message}`,
      "PAYMENT_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const payIds = list.map((p) => p.id);
  const poIds = Array.from(new Set(list.map((p) => p.purchase_order_id)));
  const invIds = Array.from(new Set(list.map((p) => p.invoice_id)));
  const custIds = Array.from(new Set(list.map((p) => p.customer_id)));
  const docIds = Array.from(
    new Set(
      list.map((p) => p.attachment_document_id).filter(Boolean) as string[],
    ),
  );

  const [posRes, invsRes, custsRes, docsRes, recRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number, external_po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<
        { id: string; po_number: string; external_po_number: string | null }[]
      >(),
    supabase
      .from("invoices")
      .select("id, invoice_number")
      .eq("company_id", session.company.id)
      .in("id", invIds)
      .returns<{ id: string; invoice_number: string }[]>(),
    supabase
      .from("customers")
      .select("id, company_name, customer_code")
      .eq("company_id", session.company.id)
      .in("id", custIds)
      .returns<{ id: string; company_name: string; customer_code: string }[]>(),
    docIds.length > 0
      ? supabase
          .from("documents")
          .select("*")
          .eq("company_id", session.company.id)
          .in("id", docIds)
          .eq("is_archived", false)
          .returns<Parameters<typeof mapDocumentRow>[0][]>()
      : Promise.resolve({
          data: [] as Parameters<typeof mapDocumentRow>[0][],
        }),
    supabase
      .from("receipts")
      .select("id, payment_id, receipt_number")
      .eq("company_id", session.company.id)
      .in("payment_id", payIds)
      .neq("status", "cancelled")
      .returns<{ id: string; payment_id: string; receipt_number: string }[]>(),
  ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p]));
  const invMap = new Map(
    (invsRes.data ?? []).map((i) => [i.id, i.invoice_number]),
  );
  const custMap = new Map((custsRes.data ?? []).map((c) => [c.id, c]));
  const docMap = new Map(
    (docsRes.data ?? []).map((d) => {
      const mapped = mapDocumentRow(d);
      return [mapped.id, mapped];
    }),
  );
  const recMap = new Map(
    (recRes.data ?? []).map((r) => [
      r.payment_id,
      { id: r.id, receipt_number: r.receipt_number },
    ]),
  );

  let mapped = list.map((r) =>
    mapPaymentRow(r, poMap, invMap, custMap, docMap, recMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (p) =>
        p.paymentNumber.toLowerCase().includes(search) ||
        p.invoiceNumber.toLowerCase().includes(search) ||
        p.poNumber.toLowerCase().includes(search) ||
        p.customerName.toLowerCase().includes(search) ||
        (p.referenceNumber ?? "").toLowerCase().includes(search),
    );
  }

  return mapped;
}

/**
 * Records full or partial payment against a finalized Invoice, blocks overpayment,
 * syncs Invoice outstanding/status (`partially_paid` / `paid` / `overdue`),
 * and optionally issues Kwitansi (`KW-...`) automatically.
 */
export async function recordPayment(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PaymentRecord> {
  assertPermission(session, "payment.manage");
  const parsed = paymentRecordSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid payment input.",
    );
  }
  const input = parsed.data;

  if (input.autoIssueKwitansi && input.initialStatus === "confirmed") {
    assertPermission(session, "receipt.manage");
  }

  const { invoice, financials } = await computeAndOptionallySyncInvoiceStatus(
    supabase,
    session,
    input.invoiceId,
    { asOfDate: input.paymentDate },
  );

  if (!SETTLEABLE_INVOICE_STATUSES.has(invoice.status)) {
    throw new DocumentStateError(
      `Cannot record payment for Invoice ${invoice.invoice_number} in '${invoice.status}' status.`,
    );
  }

  const payAmount = roundMoney(input.amount, "payment_amount");
  const outstanding = roundMoney(
    financials.outstandingAmount,
    "outstandingAmount",
  );

  if (payAmount.gt(outstanding)) {
    throw new ValidationError(
      `Payment amount (${formatCurrency(payAmount, invoice.currency)}) exceeds remaining Invoice outstanding balance (${formatCurrency(outstanding, invoice.currency)}).`,
    );
  }

  const paymentNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "PAY",
    input.paymentDate,
  );

  const nowIso = new Date().toISOString();
  const { data: created, error: insErr } = await supabase
    .from("payments")
    .insert({
      company_id: session.company.id,
      payment_number: paymentNumber,
      purchase_order_id: invoice.purchase_order_id,
      invoice_id: invoice.id,
      customer_id: invoice.customer_id,
      payment_date: input.paymentDate,
      amount: payAmount.toFixed(2),
      currency: invoice.currency,
      payment_method: input.paymentMethod,
      bank_name: input.bankName,
      bank_account: input.bankAccount,
      reference_number: input.referenceNumber,
      status: input.initialStatus,
      notes: input.notes,
      confirmed_at: input.initialStatus === "confirmed" ? nowIso : null,
      confirmed_by: input.initialStatus === "confirmed" ? session.user.id : null,
      created_by: session.user.id,
    })
    .select("*")
    .single<RawPaymentRow>();

  if (insErr || !created) {
    throw new DomainError(
      `Failed to record Payment: ${insErr?.message ?? "unknown"}`,
      "PAYMENT_CREATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "payment",
    entityId: created.id,
    entityNumber: created.payment_number,
    purchaseOrderId: invoice.purchase_order_id,
    action: "payment.recorded",
    newValues: {
      paymentNumber: created.payment_number,
      invoiceNumber: invoice.invoice_number,
      amount: created.amount,
      status: created.status,
      method: created.payment_method,
    },
  });

  if (created.status === "confirmed") {
    await computeAndOptionallySyncInvoiceStatus(supabase, session, invoice.id, {
      applyDbSync: true,
      triggerPaymentNumber: created.payment_number,
      asOfDate: input.paymentDate,
    });
  }

  let activeReceiptId: string | null = null;
  let activeReceiptNumber: string | null = null;
  if (input.autoIssueKwitansi && created.status === "confirmed") {
    const rec = await issueKwitansiForPayment(supabase, session, {
      paymentId: created.id,
      receiptDate: input.paymentDate,
      issuerName: input.issuerName,
      issuerPosition: input.issuerPosition,
    });
    activeReceiptId = rec.id;
    activeReceiptNumber = rec.receiptNumber;
  }

  return mapPaymentRow(
    created,
    new Map(),
    new Map([[invoice.id, invoice.invoice_number]]),
    new Map(),
    new Map(),
    activeReceiptId && activeReceiptNumber
      ? new Map([
          [
            created.id,
            { id: activeReceiptId, receipt_number: activeReceiptNumber },
          ],
        ])
      : new Map(),
  );
}

export async function attachPaymentProof(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  paymentId: string,
  file: {
    fileName: string;
    mimeType: string;
    fileBytes: Uint8Array;
    notes?: string | null;
  },
): Promise<StoredDocumentMetadata> {
  assertPermission(session, "payment.manage");

  const { data: existing, error: findErr } = await supabase
    .from("payments")
    .select("id, payment_number, purchase_order_id, status")
    .eq("id", paymentId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      payment_number: string;
      purchase_order_id: string;
      status: PaymentStatus;
    }>();

  if (findErr || !existing) {
    throw new NotFoundError("Payment not found.");
  }
  if (existing.status === "cancelled" || existing.status === "reversed") {
    throw new DocumentStateError(
      `Cannot attach proof to '${existing.status}' payment.`,
    );
  }

  const uploaded = await uploadDocumentRecord(
    supabase,
    adminStorageClient,
    session,
    {
      documentType: "payment_proof",
      referenceType: "payment",
      referenceId: existing.id,
      purchaseOrderId: existing.purchase_order_id,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileBytes: file.fileBytes,
      notes: file.notes ?? `Payment Proof (${existing.payment_number})`,
    },
  );

  const { error: updErr } = await supabase
    .from("payments")
    .update({ attachment_document_id: uploaded.id })
    .eq("id", existing.id)
    .eq("company_id", session.company.id);

  if (updErr) {
    throw new DomainError(
      `Uploaded file, but failed to link Payment proof: ${updErr.message}`,
      "PAYMENT_PROOF_LINK_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "payment",
    entityId: existing.id,
    entityNumber: existing.payment_number,
    purchaseOrderId: existing.purchase_order_id,
    action: "payment.proof_uploaded",
    newValues: { documentId: uploaded.id, fileName: uploaded.fileName },
  });

  return uploaded;
}

export async function transitionPaymentStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<PaymentRecord> {
  assertPermission(session, "payment.manage");
  const parsed = paymentStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Payment status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("payments")
    .select("*")
    .eq("id", input.paymentId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawPaymentRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Payment not found.");
  }

  assertPaymentTransition(existing.status, input.nextStatus);

  if (input.nextStatus === "confirmed") {
    const { financials } = await computeAndOptionallySyncInvoiceStatus(
      supabase,
      session,
      existing.invoice_id,
      { excludePaymentId: existing.id },
    );
    const payAmt = roundMoney(existing.amount, "amount");
    const rem = roundMoney(financials.outstandingAmount, "outstanding");
    if (payAmt.gt(rem)) {
      throw new ValidationError(
        `Confirming payment (${formatCurrency(payAmt, existing.currency)}) would exceed Invoice outstanding (${formatCurrency(rem, existing.currency)}).`,
      );
    }
  }

  if (input.nextStatus === "reversed" || input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a reversal/cancellation reason (at least 5 characters).",
      );
    }

    const { count: activeReceiptCount } = await supabase
      .from("receipts")
      .select("id", { count: "exact", head: true })
      .eq("company_id", session.company.id)
      .eq("payment_id", existing.id)
      .eq("status", "issued");

    if ((activeReceiptCount ?? 0) > 0) {
      throw new DocumentStateError(
        "Cancel the linked active Kwitansi before reversing or cancelling this Payment.",
      );
    }
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { status: input.nextStatus };
  if (input.nextStatus === "confirmed") {
    patch.confirmed_at = existing.confirmed_at ?? nowIso;
    patch.confirmed_by = session.user.id;
  } else {
    patch.cancelled_at = nowIso;
    patch.cancelled_by = session.user.id;
    patch.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("payments")
    .update(patch)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawPaymentRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Payment status: ${updErr?.message ?? "unknown"}`,
      "PAYMENT_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "payment",
    entityId: updated.id,
    entityNumber: updated.payment_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `payment.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  if (
    input.nextStatus === "confirmed" ||
    input.nextStatus === "reversed"
  ) {
    await computeAndOptionallySyncInvoiceStatus(
      supabase,
      session,
      updated.invoice_id,
      {
        applyDbSync: true,
        triggerPaymentNumber: updated.payment_number,
        asOfDate: updated.payment_date,
      },
    );
  }

  return mapPaymentRow(
    updated,
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
  );
}

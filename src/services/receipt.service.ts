import type { SupabaseClient } from "@supabase/supabase-js";
import { assertPermission, assertRoleOrPermission } from "@/lib/auth/permissions";
import { amountToIndonesianWords, roundMoney } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  receiptCancelSchema,
  receiptIssueSchema,
} from "@/lib/validators/payment";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import type {
  PaymentMethod,
  PaymentStatus,
  ReceiptDetailData,
  ReceiptRecord,
  ReceiptStatus,
  UserSessionContext,
} from "@/types/domain";

interface RawReceiptRow {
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
  status: ReceiptStatus;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

function mapReceiptRow(
  row: RawReceiptRow,
  payMap: Map<string, { payment_number: string; currency: string }>,
  invMap: Map<string, string>,
  poMap: Map<string, string>,
  custMap: Map<string, { company_name: string; customer_code: string }>,
): ReceiptRecord {
  const pay = payMap.get(row.payment_id);
  const cust = custMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    receiptNumber: row.receipt_number,
    paymentId: row.payment_id,
    paymentNumber: pay?.payment_number ?? "",
    invoiceId: row.invoice_id,
    invoiceNumber: invMap.get(row.invoice_id) ?? "",
    purchaseOrderId: row.purchase_order_id,
    poNumber: poMap.get(row.purchase_order_id) ?? "",
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    receiptDate: row.receipt_date,
    amount: roundMoney(row.amount, "receipt_amount").toFixed(2),
    currency: pay?.currency ?? "IDR",
    amountInWords: row.amount_in_words,
    paymentPurpose: row.payment_purpose,
    issuerName: row.issuer_name,
    issuerPosition: row.issuer_position,
    documentId: row.document_id,
    status: row.status,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ListReceiptsOptions {
  invoiceId?: string;
  paymentId?: string;
  purchaseOrderId?: string;
  status?: ReceiptStatus;
  search?: string;
}

export async function listReceipts(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListReceiptsOptions = {},
): Promise<ReceiptRecord[]> {
  assertRoleOrPermission(
    session,
    ["admin", "sales", "finance"],
    ["receipt.manage", "payment.view", "payment.manage"],
  );

  let query = supabase
    .from("receipts")
    .select("*")
    .eq("company_id", session.company.id);

  if (options.invoiceId) query = query.eq("invoice_id", options.invoiceId);
  if (options.paymentId) query = query.eq("payment_id", options.paymentId);
  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.status) query = query.eq("status", options.status);

  const { data: rows, error } = await query
    .order("receipt_date", { ascending: false })
    .order("created_at", { ascending: false })
    .returns<RawReceiptRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load Kwitansi receipts: ${error.message}`,
      "RECEIPT_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const payIds = Array.from(new Set(list.map((r) => r.payment_id)));
  const invIds = Array.from(new Set(list.map((r) => r.invoice_id)));
  const poIds = Array.from(new Set(list.map((r) => r.purchase_order_id)));
  const custIds = Array.from(new Set(list.map((r) => r.customer_id)));

  const [paysRes, invsRes, posRes, custsRes] = await Promise.all([
    supabase
      .from("payments")
      .select("id, payment_number, currency")
      .eq("company_id", session.company.id)
      .in("id", payIds)
      .returns<{ id: string; payment_number: string; currency: string }[]>(),
    supabase
      .from("invoices")
      .select("id, invoice_number")
      .eq("company_id", session.company.id)
      .in("id", invIds)
      .returns<{ id: string; invoice_number: string }[]>(),
    supabase
      .from("purchase_orders")
      .select("id, po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<{ id: string; po_number: string }[]>(),
    supabase
      .from("customers")
      .select("id, company_name, customer_code")
      .eq("company_id", session.company.id)
      .in("id", custIds)
      .returns<{ id: string; company_name: string; customer_code: string }[]>(),
  ]);

  const payMap = new Map((paysRes.data ?? []).map((p) => [p.id, p]));
  const invMap = new Map(
    (invsRes.data ?? []).map((i) => [i.id, i.invoice_number]),
  );
  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p.po_number]));
  const custMap = new Map((custsRes.data ?? []).map((c) => [c.id, c]));

  let mapped = list.map((r) =>
    mapReceiptRow(r, payMap, invMap, poMap, custMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (r) =>
        r.receiptNumber.toLowerCase().includes(search) ||
        r.paymentNumber.toLowerCase().includes(search) ||
        r.invoiceNumber.toLowerCase().includes(search) ||
        r.poNumber.toLowerCase().includes(search) ||
        r.customerName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getReceiptDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  receiptId: string,
): Promise<ReceiptDetailData> {
  assertRoleOrPermission(
    session,
    ["admin", "sales", "finance"],
    ["receipt.manage", "payment.view", "payment.manage"],
  );

  const { data: row, error } = await supabase
    .from("receipts")
    .select("*")
    .eq("id", receiptId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawReceiptRow>();

  if (error || !row) {
    throw new NotFoundError("Kwitansi not found.");
  }

  const [payRes, invRes, poRes, custRes] = await Promise.all([
    supabase
      .from("payments")
      .select("id, payment_number, currency, payment_method, bank_name, reference_number")
      .eq("id", row.payment_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        payment_number: string;
        currency: string;
        payment_method: PaymentMethod;
        bank_name: string | null;
        reference_number: string | null;
      }>(),
    supabase
      .from("invoices")
      .select("id, invoice_number")
      .eq("id", row.invoice_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; invoice_number: string }>(),
    supabase
      .from("purchase_orders")
      .select("id, po_number")
      .eq("id", row.purchase_order_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; po_number: string }>(),
    supabase
      .from("customers")
      .select("id, company_name, customer_code, address, npwp")
      .eq("id", row.customer_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        company_name: string;
        customer_code: string;
        address: string | null;
        npwp: string | null;
      }>(),
  ]);

  const receipt = mapReceiptRow(
    row,
    new Map(payRes.data ? [[payRes.data.id, payRes.data]] : []),
    new Map(invRes.data ? [[invRes.data.id, invRes.data.invoice_number]] : []),
    new Map(poRes.data ? [[poRes.data.id, poRes.data.po_number]] : []),
    new Map(custRes.data ? [[custRes.data.id, custRes.data]] : []),
  );

  return {
    receipt,
    paymentMethod: payRes.data?.payment_method ?? "bank_transfer",
    bankName: payRes.data?.bank_name ?? null,
    referenceNumber: payRes.data?.reference_number ?? null,
    customerAddress: custRes.data?.address ?? null,
    customerNpwp: custRes.data?.npwp ?? null,
  };
}

/**
 * Issues official Kwitansi (`KW-...`) for a confirmed Payment with Terbilang conversion.
 */
export async function issueKwitansiForPayment(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ReceiptRecord> {
  assertPermission(session, "receipt.manage");
  const parsed = receiptIssueSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Kwitansi input.",
    );
  }
  const input = parsed.data;

  const { data: payment, error: payErr } = await supabase
    .from("payments")
    .select(
      "id, payment_number, purchase_order_id, invoice_id, customer_id, payment_date, amount, currency, status",
    )
    .eq("id", input.paymentId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      payment_number: string;
      purchase_order_id: string;
      invoice_id: string;
      customer_id: string;
      payment_date: string;
      amount: string | number;
      currency: string;
      status: PaymentStatus;
    }>();

  if (payErr || !payment) {
    throw new NotFoundError("Source Payment not found.");
  }
  if (payment.status !== "confirmed") {
    throw new DocumentStateError(
      `Kwitansi can only be issued for confirmed Payments (current status: '${payment.status}').`,
    );
  }

  const { data: existingActive } = await supabase
    .from("receipts")
    .select("id, receipt_number")
    .eq("company_id", session.company.id)
    .eq("payment_id", payment.id)
    .neq("status", "cancelled")
    .returns<{ id: string; receipt_number: string }[]>();

  if ((existingActive ?? []).length > 0) {
    throw new ValidationError(
      `An active Kwitansi (${existingActive![0]!.receipt_number}) already exists for Payment ${payment.payment_number}.`,
    );
  }

  const [{ data: inv }, { data: po }] = await Promise.all([
    supabase
      .from("invoices")
      .select("id, invoice_number")
      .eq("id", payment.invoice_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; invoice_number: string }>(),
    supabase
      .from("purchase_orders")
      .select("id, po_number")
      .eq("id", payment.purchase_order_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; po_number: string }>(),
  ]);

  const receiptDate = input.receiptDate ?? payment.payment_date;
  const amountFixed = roundMoney(payment.amount, "receipt_amount").toFixed(2);
  const amountInWords = amountToIndonesianWords(
    amountFixed,
    payment.currency.toUpperCase() === "IDR" ? "Rupiah" : payment.currency,
  );

  const invoiceNum = inv?.invoice_number ?? payment.invoice_id;
  const poNum = po?.po_number ?? "";
  const defaultPurpose = poNum
    ? `Pembayaran Invoice ${invoiceNum} (PO ${poNum})`
    : `Pembayaran Invoice ${invoiceNum}`;

  const receiptNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "KW",
    receiptDate,
  );

  const { data: created, error: insErr } = await supabase
    .from("receipts")
    .insert({
      company_id: session.company.id,
      receipt_number: receiptNumber,
      payment_id: payment.id,
      invoice_id: payment.invoice_id,
      purchase_order_id: payment.purchase_order_id,
      customer_id: payment.customer_id,
      receipt_date: receiptDate,
      amount: amountFixed,
      amount_in_words: amountInWords,
      payment_purpose: input.paymentPurpose ?? defaultPurpose,
      issuer_name: input.issuerName ?? session.user.fullName,
      issuer_position: input.issuerPosition ?? "Finance",
      status: "issued",
      notes: input.notes,
      created_by: session.user.id,
    })
    .select("*")
    .single<RawReceiptRow>();

  if (insErr || !created) {
    throw new DomainError(
      `Failed to issue Kwitansi: ${insErr?.message ?? "unknown"}`,
      "RECEIPT_ISSUE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "receipt",
    entityId: created.id,
    entityNumber: created.receipt_number,
    purchaseOrderId: created.purchase_order_id,
    action: "receipt.issued",
    newValues: {
      receiptNumber: created.receipt_number,
      paymentNumber: payment.payment_number,
      amount: amountFixed,
      amountInWords,
    },
  });

  return mapReceiptRow(
    created,
    new Map([[payment.id, payment]]),
    new Map(inv ? [[inv.id, inv.invoice_number]] : []),
    new Map(po ? [[po.id, po.po_number]] : []),
    new Map(),
  );
}

export async function cancelReceipt(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ReceiptRecord> {
  assertPermission(session, "receipt.manage");
  const parsed = receiptCancelSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid cancellation request.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("receipts")
    .select("*")
    .eq("id", input.receiptId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawReceiptRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Kwitansi not found.");
  }
  if (existing.status === "cancelled") {
    throw new DocumentStateError("Kwitansi is already cancelled.");
  }

  const { data: updated, error: updErr } = await supabase
    .from("receipts")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: session.user.id,
      cancellation_reason: input.reason,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawReceiptRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to cancel Kwitansi: ${updErr?.message ?? "unknown"}`,
      "RECEIPT_CANCEL_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "receipt",
    entityId: updated.id,
    entityNumber: updated.receipt_number,
    purchaseOrderId: updated.purchase_order_id,
    action: "receipt.cancelled",
    oldValues: { status: existing.status },
    newValues: { status: "cancelled" },
    reason: input.reason,
  });

  return mapReceiptRow(updated, new Map(), new Map(), new Map(), new Map());
}

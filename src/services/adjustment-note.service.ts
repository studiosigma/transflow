import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import { assertPermission, assertRoleOrPermission } from "@/lib/auth/permissions";
import {
  calculateDocumentTotals,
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
  adjustmentNoteCreateSchema,
  adjustmentTransitionSchema,
} from "@/lib/validators/invoice";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import type {
  AdjustmentNoteRecord,
  AdjustmentNoteStatus,
  InvoiceStatus,
  UserSessionContext,
} from "@/types/domain";

const ADJUSTMENT_ALLOWED_TRANSITIONS: Record<
  AdjustmentNoteStatus,
  readonly AdjustmentNoteStatus[]
> = {
  draft: ["issued", "applied", "cancelled"],
  issued: ["applied", "cancelled"],
  applied: ["cancelled"],
  cancelled: [],
};

const ACTIVE_ADJUSTMENT_STATUSES = new Set<AdjustmentNoteStatus>([
  "issued",
  "applied",
]);

const FINALIZED_INVOICE_STATUSES = new Set<InvoiceStatus>([
  "issued",
  "partially_paid",
  "paid",
  "overdue",
]);

export function assertAdjustmentTransition(
  currentStatus: AdjustmentNoteStatus,
  nextStatus: AdjustmentNoteStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Adjustment Note is already in '${currentStatus}' status.`,
    );
  }
  const allowed = ADJUSTMENT_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Adjustment Note from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

interface RawAdjustmentRow {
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

function mapAdjustmentRow(
  noteType: "credit_note" | "debit_note",
  row: RawAdjustmentRow,
  poMap: Map<string, string>,
  invMap: Map<string, string>,
  custMap: Map<string, { company_name: string; customer_code: string }>,
): AdjustmentNoteRecord {
  const cust = custMap.get(row.customer_id);
  return {
    id: row.id,
    noteType,
    companyId: row.company_id,
    noteNumber:
      (noteType === "credit_note"
        ? row.credit_note_number
        : row.debit_note_number) ?? "",
    purchaseOrderId: row.purchase_order_id,
    poNumber: poMap.get(row.purchase_order_id) ?? "",
    invoiceId: row.invoice_id,
    invoiceNumber: invMap.get(row.invoice_id) ?? "",
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    issueDate: row.issue_date,
    reason: row.reason,
    currency: row.currency,
    subtotal: roundMoney(row.subtotal, "adj_sub").toFixed(2),
    taxBase: roundMoney(row.tax_base, "adj_tb").toFixed(2),
    taxTotal: roundMoney(row.tax_total, "adj_tax").toFixed(2),
    grandTotal: roundMoney(row.grand_total, "adj_gt").toFixed(2),
    status: row.status,
    appliedAt: row.applied_at,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
  };
}

async function fetchInvoiceAdjustmentTotals(
  supabase: SupabaseClient,
  companyId: string,
  invoiceId: string,
  excludeNoteId?: { type: "credit_note" | "debit_note"; id: string },
) {
  const [cnsRes, dnsRes] = await Promise.all([
    supabase
      .from("credit_notes")
      .select("id, grand_total, status")
      .eq("company_id", companyId)
      .eq("invoice_id", invoiceId)
      .in("status", ["issued", "applied"])
      .returns<{ id: string; grand_total: string | number }[]>(),
    supabase
      .from("debit_notes")
      .select("id, grand_total, status")
      .eq("company_id", companyId)
      .eq("invoice_id", invoiceId)
      .in("status", ["issued", "applied"])
      .returns<{ id: string; grand_total: string | number }[]>(),
  ]);

  const cnSum = (cnsRes.data ?? [])
    .filter(
      (c) =>
        !(excludeNoteId?.type === "credit_note" && excludeNoteId.id === c.id),
    )
    .reduce(
      (acc, c) => acc.add(toDecimal(c.grand_total, "cn")),
      new Decimal(0),
    );
  const dnSum = (dnsRes.data ?? [])
    .filter(
      (d) =>
        !(excludeNoteId?.type === "debit_note" && excludeNoteId.id === d.id),
    )
    .reduce(
      (acc, d) => acc.add(toDecimal(d.grand_total, "dn")),
      new Decimal(0),
    );

  return { cnSum, dnSum };
}

async function createAdjustmentNoteInternal(
  supabase: SupabaseClient,
  session: UserSessionContext,
  noteType: "credit_note" | "debit_note",
  rawInput: unknown,
): Promise<AdjustmentNoteRecord> {
  assertPermission(session, "adjustment_note.manage");
  const parsed = adjustmentNoteCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid adjustment note input.",
    );
  }
  const input = parsed.data;

  const { data: invoice, error: invErr } = await supabase
    .from("invoices")
    .select(
      "id, invoice_number, purchase_order_id, customer_id, currency, grand_total, status",
    )
    .eq("id", input.invoiceId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      invoice_number: string;
      purchase_order_id: string;
      customer_id: string;
      currency: string;
      grand_total: string | number;
      status: InvoiceStatus;
    }>();

  if (invErr || !invoice) {
    throw new NotFoundError("Target Invoice not found.");
  }
  if (!FINALIZED_INVOICE_STATUSES.has(invoice.status)) {
    throw new DocumentStateError(
      `Credit/Debit Notes can only be issued against finalized Invoices (current status: '${invoice.status}').`,
    );
  }

  const requestedTaxIds = Array.from(
    new Set(input.items.map((i) => i.taxRateId).filter(Boolean) as string[]),
  );
  const { data: taxRows } =
    requestedTaxIds.length > 0
      ? await supabase
          .from("tax_rates")
          .select("id, rate_percent")
          .eq("company_id", session.company.id)
          .in("id", requestedTaxIds)
          .returns<{ id: string; rate_percent: string | number }[]>()
      : { data: [] };

  const taxMap = new Map(
    (taxRows ?? []).map((t) => [t.id, String(t.rate_percent)]),
  );

  const calcInputs = input.items.map((line) => ({
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountType: "none" as const,
    discountValue: 0,
    taxRatePercent:
      line.taxRateId && taxMap.has(line.taxRateId)
        ? taxMap.get(line.taxRateId)!
        : (line.taxRatePercent ?? 0),
  }));

  const totals = calculateDocumentTotals(calcInputs, {
    taxCalculationMode: "line_sum",
  });

  if (noteType === "credit_note") {
    const { cnSum, dnSum } = await fetchInvoiceAdjustmentTotals(
      supabase,
      session.company.id,
      invoice.id,
    );
    const projectedNet = toDecimal(invoice.grand_total, "inv_gt")
      .sub(cnSum)
      .sub(toDecimal(totals.grandTotal, "new_cn_gt"))
      .add(dnSum);

    if (projectedNet.lt(0)) {
      throw new ValidationError(
        "Credit Note cannot reduce Net Invoice Total below zero.",
      );
    }
  }

  const seqType = noteType === "credit_note" ? "CN" : "DN";
  const noteNumber = await generateNextDocumentNumber(
    supabase,
    session,
    seqType,
    input.issueDate,
  );

  const headerTable = noteType === "credit_note" ? "credit_notes" : "debit_notes";
  const itemsTable =
    noteType === "credit_note" ? "credit_note_items" : "debit_note_items";
  const numberCol =
    noteType === "credit_note" ? "credit_note_number" : "debit_note_number";
  const fkCol = noteType === "credit_note" ? "credit_note_id" : "debit_note_id";

  const nowIso = new Date().toISOString();
  const { data: createdHeader, error: headerErr } = await supabase
    .from(headerTable)
    .insert({
      company_id: session.company.id,
      [numberCol]: noteNumber,
      purchase_order_id: invoice.purchase_order_id,
      invoice_id: invoice.id,
      customer_id: invoice.customer_id,
      issue_date: input.issueDate,
      reason: input.reason,
      currency: invoice.currency,
      subtotal: totals.subtotal,
      tax_base: totals.taxBase,
      tax_total: totals.taxTotal,
      grand_total: totals.grandTotal,
      status: "draft",
      applied_at: null,
      notes: input.notes,
      created_by: session.user.id,
    })
    .select("*")
    .single<RawAdjustmentRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create ${seqType}: ${headerErr?.message ?? "unknown"}`,
      "ADJUSTMENT_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase.from(itemsTable).insert(
    input.items.map((line, idx) => {
      const calc = totals.lines[idx]!;
      return {
        company_id: session.company.id,
        [fkCol]: createdHeader.id,
        invoice_item_id: line.invoiceItemId,
        line_no: idx + 1,
        product_id: line.productId,
        sku_snapshot: line.skuSnapshot,
        product_name_snapshot: line.productNameSnapshot,
        unit_snapshot: line.unitSnapshot,
        quantity: calc.quantity,
        unit_price: calc.unitPrice,
        tax_rate_id: line.taxRateId,
        tax_rate_percent: calc.taxRatePercent,
        tax_amount: calc.taxAmount,
        line_subtotal: calc.lineSubtotal,
        line_total: calc.lineTotal,
        notes: line.notes,
      };
    }),
  );

  if (itemsErr) {
    throw new DomainError(
      `${seqType} saved, but failed to insert items: ${itemsErr.message}`,
      "ADJUSTMENT_ITEMS_FAILED",
      500,
    );
  }

  let finalHeader = createdHeader;
  if (input.initialStatus !== "draft") {
    const { data: finalized, error: finErr } = await supabase
      .from(headerTable)
      .update({
        status: input.initialStatus,
        applied_at: input.initialStatus === "applied" ? nowIso : null,
      })
      .eq("id", createdHeader.id)
      .eq("company_id", session.company.id)
      .select("*")
      .single<RawAdjustmentRow>();

    if (finErr || !finalized) {
      throw new DomainError(
        `${seqType} items saved, but failed to finalize status: ${finErr?.message ?? "unknown"}`,
        "ADJUSTMENT_FINALIZE_FAILED",
        500,
      );
    }
    finalHeader = finalized;
  }

  await recordAuditLog(supabase, session, {
    entityType: noteType,
    entityId: finalHeader.id,
    entityNumber: noteNumber,
    purchaseOrderId: invoice.purchase_order_id,
    action: `${noteType}.created`,
    newValues: {
      noteNumber,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      status: finalHeader.status,
      grandTotal: finalHeader.grand_total,
    },
    reason: input.reason,
  });

  return mapAdjustmentRow(
    noteType,
    finalHeader,
    new Map(),
    new Map([[invoice.id, invoice.invoice_number]]),
    new Map(),
  );
}

async function transitionAdjustmentNoteInternal(
  supabase: SupabaseClient,
  session: UserSessionContext,
  noteType: "credit_note" | "debit_note",
  rawInput: unknown,
): Promise<AdjustmentNoteRecord> {
  const parsed = adjustmentTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid status transition.",
    );
  }
  const input = parsed.data;

  const headerTable = noteType === "credit_note" ? "credit_notes" : "debit_notes";
  const numberCol =
    noteType === "credit_note" ? "credit_note_number" : "debit_note_number";

  const { data: existing, error: findErr } = await supabase
    .from(headerTable)
    .select("*")
    .eq("id", input.noteId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawAdjustmentRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Adjustment note not found.");
  }

  assertAdjustmentTransition(existing.status, input.nextStatus);

  if (
    input.nextStatus === "cancelled" &&
    ACTIVE_ADJUSTMENT_STATUSES.has(existing.status)
  ) {
    assertPermission(session, "document.cancel_final");
  } else {
    assertPermission(session, "adjustment_note.manage");
  }

  if (input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }
  }

  // Re-verify Net Invoice Total >= 0 before activating Credit Note or cancelling Debit Note
  if (
    (noteType === "credit_note" &&
      ACTIVE_ADJUSTMENT_STATUSES.has(input.nextStatus)) ||
    (noteType === "debit_note" && input.nextStatus === "cancelled")
  ) {
    const [{ data: inv }, { cnSum, dnSum }] = await Promise.all([
      supabase
        .from("invoices")
        .select("grand_total")
        .eq("id", existing.invoice_id)
        .eq("company_id", session.company.id)
        .maybeSingle<{ grand_total: string | number }>(),
      fetchInvoiceAdjustmentTotals(supabase, session.company.id, existing.invoice_id, {
        type: noteType,
        id: existing.id,
      }),
    ]);

    if (inv) {
      const addCn =
        noteType === "credit_note" &&
        ACTIVE_ADJUSTMENT_STATUSES.has(input.nextStatus)
          ? toDecimal(existing.grand_total, "cn")
          : new Decimal(0);
      const projectedNet = toDecimal(inv.grand_total, "inv_gt")
        .sub(cnSum.add(addCn))
        .add(dnSum);

      if (projectedNet.lt(0)) {
        throw new ValidationError(
          "This adjustment transition would make Net Invoice Total negative.",
        );
      }
    }
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { status: input.nextStatus };
  if (input.nextStatus === "applied") {
    patch.applied_at = existing.applied_at ?? nowIso;
  } else if (input.nextStatus === "cancelled") {
    patch.cancelled_at = nowIso;
    patch.cancelled_by = session.user.id;
    patch.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from(headerTable)
    .update(patch)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawAdjustmentRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update adjustment note: ${updErr?.message ?? "unknown"}`,
      "ADJUSTMENT_STATUS_FAILED",
      500,
    );
  }

  const entityNumber = String(
    (updated as unknown as Record<string, unknown>)[numberCol] ?? "",
  );
  await recordAuditLog(supabase, session, {
    entityType: noteType,
    entityId: updated.id,
    entityNumber,
    purchaseOrderId: updated.purchase_order_id,
    action: `${noteType}.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapAdjustmentRow(noteType, updated, new Map(), new Map(), new Map());
}

export async function createCreditNote(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
) {
  return createAdjustmentNoteInternal(supabase, session, "credit_note", rawInput);
}

export async function createDebitNote(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
) {
  return createAdjustmentNoteInternal(supabase, session, "debit_note", rawInput);
}

export async function transitionCreditNoteStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
) {
  return transitionAdjustmentNoteInternal(
    supabase,
    session,
    "credit_note",
    rawInput,
  );
}

export async function transitionDebitNoteStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
) {
  return transitionAdjustmentNoteInternal(
    supabase,
    session,
    "debit_note",
    rawInput,
  );
}

export async function listAdjustmentNotes(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: { invoiceId?: string; purchaseOrderId?: string } = {},
): Promise<AdjustmentNoteRecord[]> {
  assertRoleOrPermission(
    session,
    ["admin", "sales", "finance"],
    ["adjustment_note.manage", "invoice.manage"],
  );

  let cnQuery = supabase
    .from("credit_notes")
    .select("*")
    .eq("company_id", session.company.id)
    .order("issue_date", { ascending: false });
  let dnQuery = supabase
    .from("debit_notes")
    .select("*")
    .eq("company_id", session.company.id)
    .order("issue_date", { ascending: false });

  if (options.invoiceId) {
    cnQuery = cnQuery.eq("invoice_id", options.invoiceId);
    dnQuery = dnQuery.eq("invoice_id", options.invoiceId);
  }
  if (options.purchaseOrderId) {
    cnQuery = cnQuery.eq("purchase_order_id", options.purchaseOrderId);
    dnQuery = dnQuery.eq("purchase_order_id", options.purchaseOrderId);
  }

  const [cnsRes, dnsRes] = await Promise.all([
    cnQuery.returns<RawAdjustmentRow[]>(),
    dnQuery.returns<RawAdjustmentRow[]>(),
  ]);

  const cns = cnsRes.data ?? [];
  const dns = dnsRes.data ?? [];
  const all = [...cns, ...dns];
  if (all.length === 0) return [];

  const poIds = Array.from(new Set(all.map((r) => r.purchase_order_id)));
  const invIds = Array.from(new Set(all.map((r) => r.invoice_id)));
  const custIds = Array.from(new Set(all.map((r) => r.customer_id)));

  const [posRes, invsRes, custsRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<{ id: string; po_number: string }[]>(),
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
  ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p.po_number]));
  const invMap = new Map(
    (invsRes.data ?? []).map((i) => [i.id, i.invoice_number]),
  );
  const custMap = new Map((custsRes.data ?? []).map((c) => [c.id, c]));

  const combined: AdjustmentNoteRecord[] = [
    ...cns.map((r) =>
      mapAdjustmentRow("credit_note", r, poMap, invMap, custMap),
    ),
    ...dns.map((r) =>
      mapAdjustmentRow("debit_note", r, poMap, invMap, custMap),
    ),
  ];

  combined.sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  return combined;
}

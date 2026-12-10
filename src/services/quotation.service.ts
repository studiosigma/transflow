import type { SupabaseClient } from "@supabase/supabase-js";
import { assertPermission, assertRoleOrPermission } from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  ImmutableDocumentError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  quotationCreateSchema,
  quotationStatusTransitionSchema,
  quotationUpdateSchema,
} from "@/lib/validators/quotation";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import { resolveTransactionItemsAndTotals } from "@/services/transaction-pricing.service";
import type {
  DiscountType,
  PoStatus,
  ProductItemType,
  QuotationDetailData,
  QuotationLineItemRecord,
  QuotationRecord,
  QuotationStatus,
  UserSessionContext,
} from "@/types/domain";

const QUOTATION_ALLOWED_TRANSITIONS: Record<
  QuotationStatus,
  readonly QuotationStatus[]
> = {
  draft: ["sent", "approved", "rejected"],
  sent: ["negotiation", "approved", "rejected", "expired"],
  negotiation: ["sent", "approved", "rejected", "expired"],
  approved: [],
  rejected: [],
  expired: [],
};

const IMMUTABLE_QUOTATION_STATUSES = new Set<QuotationStatus>([
  "approved",
  "rejected",
  "expired",
]);

/**
 * Evaluates effective status (marks `sent` / `negotiation` past `validUntil` as `expired`).
 */
export function getEffectiveQuotationStatus(
  status: QuotationStatus,
  validUntil: string,
  asOfDate = new Date().toISOString().slice(0, 10),
): QuotationStatus {
  if ((status === "sent" || status === "negotiation") && validUntil < asOfDate) {
    return "expired";
  }
  return status;
}

/**
 * Validates Quotation workflow transitions and guards against approving expired quotes.
 */
export function assertQuotationTransition(
  currentStatus: QuotationStatus,
  nextStatus: QuotationStatus,
  validUntil: string,
  asOfDate = new Date().toISOString().slice(0, 10),
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Quotation is already in '${currentStatus}' status.`,
    );
  }

  const allowed = QUOTATION_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Quotation from '${currentStatus}' to '${nextStatus}'.`,
    );
  }

  if (nextStatus === "approved" && validUntil < asOfDate) {
    throw new DocumentStateError(
      `Quotation expired on ${validUntil} and cannot be approved. Duplicate it to create a valid quotation.`,
    );
  }
}

interface RawQuotationRow {
  id: string;
  company_id: string;
  quotation_number: string;
  revision_no: number;
  customer_id: string;
  customer_contact_id: string | null;
  sales_person_id: string | null;
  quotation_date: string;
  valid_until: string;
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
  status: QuotationStatus;
  terms_and_conditions: string | null;
  notes: string | null;
  approved_at: string | null;
  approved_by: string | null;
  rejected_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface RawQuotationItemRow {
  id: string;
  company_id: string;
  quotation_id: string;
  line_no: number;
  product_id: string | null;
  sku_snapshot: string;
  product_name_snapshot: string;
  description_snapshot: string | null;
  unit_snapshot: string;
  item_type_snapshot: ProductItemType;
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

function mapQuotationRow(
  row: RawQuotationRow,
  customerMap: Map<string, { company_name: string; customer_code: string }>,
  contactMap: Map<string, string>,
  userMap: Map<string, string>,
): QuotationRecord {
  const cust = customerMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    quotationNumber: row.quotation_number,
    revisionNo: row.revision_no,
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Unknown Customer",
    customerCode: cust?.customer_code ?? "",
    customerContactId: row.customer_contact_id,
    customerContactName: row.customer_contact_id
      ? (contactMap.get(row.customer_contact_id) ?? null)
      : null,
    salesPersonId: row.sales_person_id,
    salesPersonName: row.sales_person_id
      ? (userMap.get(row.sales_person_id) ?? null)
      : null,
    quotationDate: row.quotation_date,
    validUntil: row.valid_until,
    paymentTermsLabel: row.payment_terms_label,
    paymentTermsDays: row.payment_terms_days,
    currency: row.currency,
    subtotal: roundMoney(row.subtotal, "subtotal").toFixed(2),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "discountValue").toFixed(2),
    discountTotal: roundMoney(row.discount_total, "discountTotal").toFixed(2),
    taxBase: roundMoney(row.tax_base, "taxBase").toFixed(2),
    taxTotal: roundMoney(row.tax_total, "taxTotal").toFixed(2),
    grandTotal: roundMoney(row.grand_total, "grandTotal").toFixed(2),
    status: row.status,
    effectiveStatus: getEffectiveQuotationStatus(row.status, row.valid_until),
    termsAndConditions: row.terms_and_conditions,
    notes: row.notes,
    approvedAt: row.approved_at,
    approvedBy: row.approved_by,
    rejectedReason: row.rejected_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapQuotationItemRow(row: RawQuotationItemRow): QuotationLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    quotationId: row.quotation_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    descriptionSnapshot: row.description_snapshot,
    unitSnapshot: row.unit_snapshot,
    itemTypeSnapshot: row.item_type_snapshot,
    quantity: toDecimal(row.quantity, "quantity").toFixed(4),
    unitPrice: roundMoney(row.unit_price, "unitPrice").toFixed(2),
    costPriceSnapshot: roundMoney(
      row.cost_price_snapshot,
      "costPriceSnapshot",
    ).toFixed(2),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "discountValue").toFixed(2),
    discountAmount: roundMoney(row.discount_amount, "discountAmount").toFixed(2),
    taxRateId: row.tax_rate_id,
    taxRatePercent: toDecimal(row.tax_rate_percent, "taxRatePercent").toFixed(4),
    taxAmount: roundMoney(row.tax_amount, "taxAmount").toFixed(2),
    lineSubtotal: roundMoney(row.line_subtotal, "lineSubtotal").toFixed(2),
    lineTotal: roundMoney(row.line_total, "lineTotal").toFixed(2),
    notes: row.notes,
  };
}

export interface ListQuotationsOptions {
  status?: QuotationStatus;
  search?: string;
  customerId?: string;
}

export async function listQuotations(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListQuotationsOptions = {},
): Promise<QuotationRecord[]> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["quotation.manage"]);

  let query = supabase
    .from("quotations")
    .select("*")
    .eq("company_id", session.company.id)
    .order("quotation_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.status) {
    query = query.eq("status", options.status);
  }
  if (options.customerId) {
    query = query.eq("customer_id", options.customerId);
  }

  const { data: rows, error } = await query.returns<RawQuotationRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load quotations: ${error.message}`,
      "QUOTATION_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const customerIds = Array.from(new Set(list.map((q) => q.customer_id)));
  const [customersRes, contactsRes, usersRes] = await Promise.all([
    supabase
      .from("customers")
      .select("id, company_name, customer_code")
      .eq("company_id", session.company.id)
      .in("id", customerIds)
      .returns<{ id: string; company_name: string; customer_code: string }[]>(),
    supabase
      .from("customer_contacts")
      .select("id, name")
      .eq("company_id", session.company.id)
      .in("customer_id", customerIds)
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from("users")
      .select("id, full_name")
      .eq("company_id", session.company.id)
      .returns<{ id: string; full_name: string }[]>(),
  ]);

  const customerMap = new Map(
    (customersRes.data ?? []).map((c) => [c.id, c]),
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c.name]),
  );
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );

  let mapped = list.map((row) =>
    mapQuotationRow(row, customerMap, contactMap, userMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (q) =>
        q.quotationNumber.toLowerCase().includes(search) ||
        q.customerName.toLowerCase().includes(search) ||
        q.customerCode.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getQuotationDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  quotationId: string,
): Promise<QuotationDetailData> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["quotation.manage"]);

  const { data: row, error } = await supabase
    .from("quotations")
    .select("*")
    .eq("id", quotationId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawQuotationRow>();

  if (error || !row) {
    throw new NotFoundError("Quotation not found.");
  }

  const [itemsRes, customerRes, contactRes, usersRes, linkedPosRes] =
    await Promise.all([
      supabase
        .from("quotation_items")
        .select("*")
        .eq("quotation_id", row.id)
        .eq("company_id", session.company.id)
        .order("line_no", { ascending: true })
        .returns<RawQuotationItemRow[]>(),
      supabase
        .from("customers")
        .select("id, company_name, customer_code, address, npwp")
        .eq("id", row.customer_id)
        .eq("company_id", session.company.id)
        .maybeSingle<{
          id: string;
          company_name: string;
          customer_code: string;
          address: string;
          npwp: string | null;
        }>(),
      row.customer_contact_id
        ? supabase
            .from("customer_contacts")
            .select("id, name")
            .eq("id", row.customer_contact_id)
            .eq("company_id", session.company.id)
            .maybeSingle<{ id: string; name: string }>()
        : Promise.resolve({ data: null }),
      supabase
        .from("users")
        .select("id, full_name, job_title, signature_document_id")
        .eq("company_id", session.company.id)
        .returns<
          {
            id: string;
            full_name: string;
            job_title?: string | null;
            signature_document_id?: string | null;
          }[]
        >(),
      supabase
        .from("purchase_orders")
        .select("id, po_number, status")
        .eq("company_id", session.company.id)
        .eq("quotation_id", row.id)
        .order("created_at", { ascending: false })
        .returns<{ id: string; po_number: string; status: PoStatus }[]>(),
    ]);

  const customerMap = new Map(
    customerRes.data ? [[customerRes.data.id, customerRes.data]] : [],
  );
  const contactMap = new Map(
    contactRes.data ? [[contactRes.data.id, contactRes.data.name]] : [],
  );
  const userMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name]),
  );
  const salesUser = row.sales_person_id
    ? (usersRes.data ?? []).find((u) => u.id === row.sales_person_id)
    : undefined;

  return {
    quotation: mapQuotationRow(row, customerMap, contactMap, userMap),
    items: (itemsRes.data ?? []).map(mapQuotationItemRow),
    customerAddress: customerRes.data?.address ?? null,
    customerNpwp: customerRes.data?.npwp ?? null,
    salesPersonJobTitle: salesUser?.job_title ?? null,
    salesPersonSignatureDocumentId: salesUser?.signature_document_id ?? null,
    linkedPurchaseOrders: (linkedPosRes.data ?? []).map((po) => ({
      id: po.id,
      poNumber: po.po_number,
      status: po.status,
    })),
  };
}

export async function createQuotation(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<QuotationRecord> {
  assertPermission(session, "quotation.manage");
  const parsed = quotationCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid quotation input.",
    );
  }
  const input = parsed.data;

  const { totals, resolvedLines } = await resolveTransactionItemsAndTotals(
    supabase,
    session,
    input,
  );

  const quotationNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "QT",
    input.quotationDate,
  );

  const { data: createdHeader, error: headerErr } = await supabase
    .from("quotations")
    .insert({
      company_id: session.company.id,
      quotation_number: quotationNumber,
      revision_no: 1,
      customer_id: input.customerId,
      customer_contact_id: input.customerContactId,
      sales_person_id: session.user.id,
      quotation_date: input.quotationDate,
      valid_until: input.validUntil,
      payment_terms_label: input.paymentTermsLabel,
      payment_terms_days: input.paymentTermsDays,
      currency: input.currency.toUpperCase(),
      subtotal: totals.subtotal,
      discount_type: input.headerDiscountType,
      discount_value: roundMoney(
        input.headerDiscountValue,
        "headerDiscountValue",
      ).toFixed(2),
      discount_total: totals.discountTotal,
      tax_base: totals.taxBase,
      tax_total: totals.taxTotal,
      grand_total: totals.grandTotal,
      status: "draft",
      terms_and_conditions: input.termsAndConditions,
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawQuotationRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create quotation: ${headerErr?.message ?? "unknown"}`,
      "QUOTATION_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase.from("quotation_items").insert(
    resolvedLines.map((line) => ({
      company_id: session.company.id,
      quotation_id: createdHeader.id,
      ...line,
    })),
  );

  if (itemsErr) {
    throw new DomainError(
      `Quotation header saved, but failed to insert items: ${itemsErr.message}`,
      "QUOTATION_ITEMS_CREATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "quotation",
    entityId: createdHeader.id,
    entityNumber: createdHeader.quotation_number,
    action: "quotation.created",
    newValues: {
      quotationNumber: createdHeader.quotation_number,
      customerId: createdHeader.customer_id,
      grandTotal: totals.grandTotal,
      itemCount: resolvedLines.length,
    },
  });

  return mapQuotationRow(createdHeader, new Map(), new Map(), new Map());
}

export async function updateQuotation(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<QuotationRecord> {
  assertPermission(session, "quotation.manage");
  const parsed = quotationUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid quotation update.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("quotations")
    .select("*")
    .eq("id", input.id)
    .eq("company_id", session.company.id)
    .maybeSingle<RawQuotationRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Quotation not found.");
  }

  if (IMMUTABLE_QUOTATION_STATUSES.has(existing.status)) {
    throw new ImmutableDocumentError(
      `Quotation ${existing.quotation_number} is finalized (${existing.status}) and cannot be edited directly. Duplicate it to create a new revision.`,
    );
  }

  if (existing.status !== "draft" && existing.customer_id !== input.customerId) {
    throw new ImmutableDocumentError(
      "Cannot change customer on a Quotation after it has been sent.",
    );
  }

  const { totals, resolvedLines } = await resolveTransactionItemsAndTotals(
    supabase,
    session,
    input,
  );

  const nextRevision =
    existing.status === "negotiation" || existing.status === "sent"
      ? existing.revision_no + 1
      : existing.revision_no;

  const { error: delErr } = await supabase
    .from("quotation_items")
    .delete()
    .eq("quotation_id", existing.id)
    .eq("company_id", session.company.id);

  if (delErr) {
    throw new DomainError(
      `Failed to replace quotation items: ${delErr.message}`,
      "QUOTATION_ITEMS_REPLACE_FAILED",
      500,
    );
  }

  const { error: insErr } = await supabase.from("quotation_items").insert(
    resolvedLines.map((line) => ({
      company_id: session.company.id,
      quotation_id: existing.id,
      ...line,
    })),
  );

  if (insErr) {
    throw new DomainError(
      `Failed to save updated quotation items: ${insErr.message}`,
      "QUOTATION_ITEMS_REPLACE_FAILED",
      500,
    );
  }

  const { data: updated, error: updErr } = await supabase
    .from("quotations")
    .update({
      revision_no: nextRevision,
      customer_id: input.customerId,
      customer_contact_id: input.customerContactId,
      quotation_date: input.quotationDate,
      valid_until: input.validUntil,
      payment_terms_label: input.paymentTermsLabel,
      payment_terms_days: input.paymentTermsDays,
      currency: input.currency.toUpperCase(),
      subtotal: totals.subtotal,
      discount_type: input.headerDiscountType,
      discount_value: roundMoney(
        input.headerDiscountValue,
        "headerDiscountValue",
      ).toFixed(2),
      discount_total: totals.discountTotal,
      tax_base: totals.taxBase,
      tax_total: totals.taxTotal,
      grand_total: totals.grandTotal,
      terms_and_conditions: input.termsAndConditions,
      notes: input.notes,
      updated_by: session.user.id,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawQuotationRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update quotation: ${updErr?.message ?? "unknown"}`,
      "QUOTATION_UPDATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "quotation",
    entityId: updated.id,
    entityNumber: updated.quotation_number,
    action: "quotation.updated",
    oldValues: {
      revisionNo: existing.revision_no,
      grandTotal: existing.grand_total,
    },
    newValues: {
      revisionNo: updated.revision_no,
      grandTotal: updated.grand_total,
    },
  });

  return mapQuotationRow(updated, new Map(), new Map(), new Map());
}

export async function transitionQuotationStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<QuotationRecord> {
  assertPermission(session, "quotation.manage");
  const parsed = quotationStatusTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid quotation status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("quotations")
    .select("*")
    .eq("id", input.quotationId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawQuotationRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Quotation not found.");
  }

  assertQuotationTransition(
    existing.status,
    input.nextStatus,
    existing.valid_until,
  );

  if (input.nextStatus === "rejected" && !input.reason) {
    throw new ValidationError(
      "Provide a reason when rejecting a quotation.",
    );
  }

  const updatePayload: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };

  if (input.nextStatus === "approved") {
    updatePayload.approved_at = new Date().toISOString();
    updatePayload.approved_by = session.user.id;
  } else if (input.nextStatus === "rejected") {
    updatePayload.rejected_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("quotations")
    .update(updatePayload)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawQuotationRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update quotation status: ${updErr?.message ?? "unknown"}`,
      "QUOTATION_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "quotation",
    entityId: updated.id,
    entityNumber: updated.quotation_number,
    action: `quotation.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapQuotationRow(updated, new Map(), new Map(), new Map());
}

export async function duplicateQuotation(
  supabase: SupabaseClient,
  session: UserSessionContext,
  quotationId: string,
): Promise<QuotationRecord> {
  assertPermission(session, "quotation.manage");
  const detail = await getQuotationDetail(supabase, session, quotationId);

  const today = new Date().toISOString().slice(0, 10);
  const validUntilDate = new Date(Date.now() + 14 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const duplicateItems = detail.items
    .filter((i) => Boolean(i.productId))
    .map((item) => ({
      productId: item.productId!,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      discountType: item.discountType,
      discountValue: Number(item.discountValue),
      taxRateId: item.taxRateId,
      descriptionOverride: item.descriptionSnapshot,
      notes: item.notes,
    }));

  if (duplicateItems.length === 0) {
    throw new ValidationError(
      "Cannot duplicate quotation because source line items lack product references.",
    );
  }

  const created = await createQuotation(supabase, session, {
    customerId: detail.quotation.customerId,
    customerContactId: detail.quotation.customerContactId,
    quotationDate: today,
    validUntil: validUntilDate,
    paymentTermsLabel: detail.quotation.paymentTermsLabel,
    paymentTermsDays: detail.quotation.paymentTermsDays,
    currency: detail.quotation.currency,
    headerDiscountType: detail.quotation.discountType,
    headerDiscountValue: Number(detail.quotation.discountValue),
    termsAndConditions: detail.quotation.termsAndConditions,
    notes: `Duplicated from ${detail.quotation.quotationNumber}${detail.quotation.notes ? ` — ${detail.quotation.notes}` : ""}`,
    items: duplicateItems,
  });

  return created;
}

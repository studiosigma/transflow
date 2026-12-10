import type { SupabaseClient } from "@supabase/supabase-js";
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
  convertProformaSchema,
  proformaCreateSchema,
  proformaTransitionSchema,
} from "@/lib/validators/invoice";
import { recordAuditLog } from "@/services/audit.service";
import { createInvoice } from "@/services/invoice.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import type {
  DiscountType,
  InvoiceRecord,
  PoStatus,
  ProformaDetailData,
  ProformaInvoiceRecord,
  ProformaLineItemRecord,
  ProformaStatus,
  SalesOrderStatus,
  TaxCalculationMode,
  UserSessionContext,
} from "@/types/domain";

const PROFORMA_ALLOWED_TRANSITIONS: Record<
  ProformaStatus,
  readonly ProformaStatus[]
> = {
  draft: ["issued", "cancelled"],
  issued: ["converted", "cancelled"],
  converted: [],
  cancelled: [],
};

export function assertProformaTransition(
  currentStatus: ProformaStatus,
  nextStatus: ProformaStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Proforma Invoice is already in '${currentStatus}' status.`,
    );
  }
  const allowed = PROFORMA_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Proforma Invoice from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

interface RawProformaRow {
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

interface RawProformaItemRow {
  id: string;
  company_id: string;
  proforma_invoice_id: string;
  purchase_order_item_id: string | null;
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

function mapProformaRow(
  row: RawProformaRow,
  poMap: Map<string, { po_number: string; external_po_number: string | null }>,
  soMap: Map<string, string>,
  custMap: Map<string, { company_name: string; customer_code: string }>,
  invMap: Map<string, string>,
): ProformaInvoiceRecord {
  const po = poMap.get(row.purchase_order_id);
  const cust = custMap.get(row.customer_id);
  return {
    id: row.id,
    companyId: row.company_id,
    proformaNumber: row.proforma_number,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    salesOrderId: row.sales_order_id,
    soNumber: row.sales_order_id ? (soMap.get(row.sales_order_id) ?? null) : null,
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    issueDate: row.issue_date,
    dueDate: row.due_date,
    paymentTermsLabel: row.payment_terms_label,
    currency: row.currency,
    subtotal: roundMoney(row.subtotal, "pi_subtotal").toFixed(2),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "pi_disc_val").toFixed(2),
    discountTotal: roundMoney(row.discount_total, "pi_disc_tot").toFixed(2),
    taxBase: roundMoney(row.tax_base, "pi_tb").toFixed(2),
    taxTotal: roundMoney(row.tax_total, "pi_tax").toFixed(2),
    grandTotal: roundMoney(row.grand_total, "pi_gt").toFixed(2),
    status: row.status,
    convertedInvoiceId: row.converted_invoice_id,
    convertedInvoiceNumber: row.converted_invoice_id
      ? (invMap.get(row.converted_invoice_id) ?? null)
      : null,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProformaItemRow(row: RawProformaItemRow): ProformaLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    proformaInvoiceId: row.proforma_invoice_id,
    purchaseOrderItemId: row.purchase_order_item_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    descriptionSnapshot: row.description_snapshot,
    unitSnapshot: row.unit_snapshot,
    quantity: toDecimal(row.quantity, "pi_qty").toFixed(4),
    unitPrice: roundMoney(row.unit_price, "pi_price").toFixed(2),
    costPriceSnapshot: roundMoney(row.cost_price_snapshot, "pi_cost").toFixed(
      2,
    ),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "pi_dv").toFixed(2),
    discountAmount: roundMoney(row.discount_amount, "pi_da").toFixed(2),
    taxRateId: row.tax_rate_id,
    taxRatePercent: toDecimal(row.tax_rate_percent, "pi_tr").toFixed(4),
    taxAmount: roundMoney(row.tax_amount, "pi_ta").toFixed(2),
    lineSubtotal: roundMoney(row.line_subtotal, "pi_ls").toFixed(2),
    lineTotal: roundMoney(row.line_total, "pi_lt").toFixed(2),
    notes: row.notes,
  };
}

export async function listProformaInvoices(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: { purchaseOrderId?: string; status?: ProformaStatus; search?: string } = {},
): Promise<ProformaInvoiceRecord[]> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["invoice.manage"]);

  let query = supabase
    .from("proforma_invoices")
    .select("*")
    .eq("company_id", session.company.id)
    .order("issue_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.status) {
    query = query.eq("status", options.status);
  }

  const { data: rows, error } = await query.returns<RawProformaRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load Proforma Invoices: ${error.message}`,
      "PROFORMA_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const poIds = Array.from(new Set(list.map((p) => p.purchase_order_id)));
  const custIds = Array.from(new Set(list.map((p) => p.customer_id)));
  const invIds = Array.from(
    new Set(
      list.map((p) => p.converted_invoice_id).filter(Boolean) as string[],
    ),
  );

  const [posRes, custsRes, invsRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number, external_po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<
        { id: string; po_number: string; external_po_number: string | null }[]
      >(),
    supabase
      .from("customers")
      .select("id, company_name, customer_code")
      .eq("company_id", session.company.id)
      .in("id", custIds)
      .returns<{ id: string; company_name: string; customer_code: string }[]>(),
    invIds.length > 0
      ? supabase
          .from("invoices")
          .select("id, invoice_number")
          .eq("company_id", session.company.id)
          .in("id", invIds)
          .returns<{ id: string; invoice_number: string }[]>()
      : Promise.resolve({
          data: [] as { id: string; invoice_number: string }[],
        }),
  ]);

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p]));
  const custMap = new Map((custsRes.data ?? []).map((c) => [c.id, c]));
  const invMap = new Map(
    (invsRes.data ?? []).map((i) => [i.id, i.invoice_number]),
  );

  let mapped = list.map((r) =>
    mapProformaRow(r, poMap, new Map(), custMap, invMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (p) =>
        p.proformaNumber.toLowerCase().includes(search) ||
        p.poNumber.toLowerCase().includes(search) ||
        p.customerName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getProformaDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  proformaId: string,
): Promise<ProformaDetailData> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["invoice.manage"]);

  const { data: row, error } = await supabase
    .from("proforma_invoices")
    .select("*")
    .eq("id", proformaId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawProformaRow>();

  if (error || !row) {
    throw new NotFoundError("Proforma Invoice not found.");
  }

  const [itemsRes, poRes, soRes, custRes, invRes] = await Promise.all([
    supabase
      .from("proforma_invoice_items")
      .select("*")
      .eq("proforma_invoice_id", row.id)
      .eq("company_id", session.company.id)
      .order("line_no", { ascending: true })
      .returns<RawProformaItemRow[]>(),
    supabase
      .from("purchase_orders")
      .select("id, po_number, external_po_number")
      .eq("id", row.purchase_order_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        po_number: string;
        external_po_number: string | null;
      }>(),
    row.sales_order_id
      ? supabase
          .from("sales_orders")
          .select("id, so_number")
          .eq("id", row.sales_order_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; so_number: string }>()
      : Promise.resolve({ data: null }),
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
    row.converted_invoice_id
      ? supabase
          .from("invoices")
          .select("id, invoice_number")
          .eq("id", row.converted_invoice_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; invoice_number: string }>()
      : Promise.resolve({ data: null }),
  ]);

  return {
    proforma: mapProformaRow(
      row,
      new Map(poRes.data ? [[poRes.data.id, poRes.data]] : []),
      new Map(soRes.data ? [[soRes.data.id, soRes.data.so_number]] : []),
      new Map(custRes.data ? [[custRes.data.id, custRes.data]] : []),
      new Map(invRes.data ? [[invRes.data.id, invRes.data.invoice_number]] : []),
    ),
    items: (itemsRes.data ?? []).map(mapProformaItemRow),
    customerAddress: custRes.data?.address ?? null,
    customerNpwp: custRes.data?.npwp ?? null,
  };
}

export async function createProformaInvoice(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ProformaInvoiceRecord> {
  assertPermission(session, "invoice.manage");
  const parsed = proformaCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Proforma Invoice input.",
    );
  }
  const input = parsed.data;
  if (input.dueDate < input.issueDate) {
    throw new ValidationError("Due date cannot precede issue date.");
  }

  const [{ data: po }, { data: poItems }, { data: settings }, { data: taxes }] =
    await Promise.all([
      supabase
        .from("purchase_orders")
        .select(
          "id, po_number, external_po_number, customer_id, payment_terms_label, currency, status",
        )
        .eq("id", input.purchaseOrderId)
        .eq("company_id", session.company.id)
        .maybeSingle<{
          id: string;
          po_number: string;
          external_po_number: string | null;
          customer_id: string;
          payment_terms_label: string;
          currency: string;
          status: PoStatus;
        }>(),
      supabase
        .from("purchase_order_items")
        .select(
          "id, product_id, sku_snapshot, product_name_snapshot, description_snapshot, unit_snapshot, unit_price, cost_price_snapshot, discount_type, discount_value, tax_rate_id, tax_rate_percent",
        )
        .eq("purchase_order_id", input.purchaseOrderId)
        .eq("company_id", session.company.id)
        .returns<
          {
            id: string;
            product_id: string | null;
            sku_snapshot: string;
            product_name_snapshot: string;
            description_snapshot: string | null;
            unit_snapshot: string;
            unit_price: string | number;
            cost_price_snapshot: string | number;
            discount_type: DiscountType;
            discount_value: string | number;
            tax_rate_id: string | null;
            tax_rate_percent: string | number;
          }[]
        >(),
      supabase
        .from("settings")
        .select("tax_calculation_mode, default_tax_rate_id")
        .eq("company_id", session.company.id)
        .maybeSingle<{
          tax_calculation_mode: TaxCalculationMode;
          default_tax_rate_id: string | null;
        }>(),
      supabase
        .from("tax_rates")
        .select("id, rate_percent")
        .eq("company_id", session.company.id)
        .returns<{ id: string; rate_percent: string | number }[]>(),
    ]);

  if (!po) {
    throw new NotFoundError("Customer PO not found.");
  }
  if (po.status === "received" || po.status === "cancelled") {
    throw new DocumentStateError(
      `Cannot issue Proforma Invoice for Customer PO ${po.po_number} with status '${po.status}'.`,
    );
  }

  if (input.salesOrderId) {
    const { data: so } = await supabase
      .from("sales_orders")
      .select("id, purchase_order_id, status")
      .eq("id", input.salesOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        purchase_order_id: string;
        status: SalesOrderStatus;
      }>();
    if (!so || so.purchase_order_id !== po.id || so.status === "cancelled") {
      throw new ValidationError(
        "Selected Sales Order is invalid or cancelled.",
      );
    }
  }

  const poItemMap = new Map((poItems ?? []).map((p) => [p.id, p]));
  const taxMap = new Map(
    (taxes ?? []).map((t) => [t.id, String(t.rate_percent)]),
  );

  const calcEntries = input.items.map((line) => {
    const poi = poItemMap.get(line.purchaseOrderItemId);
    if (!poi) {
      throw new NotFoundError(
        `PO item ${line.purchaseOrderItemId} does not belong to this Customer PO.`,
      );
    }
    const unitPrice =
      line.unitPrice !== undefined ? line.unitPrice : Number(poi.unit_price);
    const taxRateId = line.taxRateId ?? poi.tax_rate_id;
    const taxPercent =
      taxRateId && taxMap.has(taxRateId)
        ? taxMap.get(taxRateId)!
        : String(poi.tax_rate_percent);

    return {
      line,
      poi,
      taxRateId,
      calcInput: {
        quantity: line.quantity,
        unitPrice,
        discountType: line.discountType,
        discountValue: line.discountValue,
        taxRatePercent: taxPercent,
      },
    };
  });

  const taxMode: TaxCalculationMode =
    settings?.tax_calculation_mode ?? "line_sum";
  const defaultHeaderTaxPercent =
    settings?.default_tax_rate_id && taxMap.has(settings.default_tax_rate_id)
      ? taxMap.get(settings.default_tax_rate_id)!
      : (calcEntries[0]?.calcInput.taxRatePercent ?? "0");

  const totals = calculateDocumentTotals(
    calcEntries.map((e) => e.calcInput),
    {
      headerDiscountType: input.headerDiscountType,
      headerDiscountValue: input.headerDiscountValue,
      taxCalculationMode: taxMode,
      headerTaxRatePercent: defaultHeaderTaxPercent,
    },
  );

  const proformaNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "PI",
    input.issueDate,
  );

  const { data: created, error: insErr } = await supabase
    .from("proforma_invoices")
    .insert({
      company_id: session.company.id,
      proforma_number: proformaNumber,
      purchase_order_id: po.id,
      sales_order_id: input.salesOrderId,
      customer_id: po.customer_id,
      issue_date: input.issueDate,
      due_date: input.dueDate,
      payment_terms_label: input.paymentTermsLabel ?? po.payment_terms_label,
      currency: po.currency,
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
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawProformaRow>();

  if (insErr || !created) {
    throw new DomainError(
      `Failed to create Proforma Invoice: ${insErr?.message ?? "unknown"}`,
      "PROFORMA_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase
    .from("proforma_invoice_items")
    .insert(
      calcEntries.map((entry, idx) => {
        const lineCalc = totals.lines[idx]!;
        return {
          company_id: session.company.id,
          proforma_invoice_id: created.id,
          purchase_order_item_id: entry.poi.id,
          line_no: idx + 1,
          product_id: entry.poi.product_id,
          sku_snapshot: entry.poi.sku_snapshot,
          product_name_snapshot: entry.poi.product_name_snapshot,
          description_snapshot: entry.poi.description_snapshot,
          unit_snapshot: entry.poi.unit_snapshot,
          quantity: lineCalc.quantity,
          unit_price: lineCalc.unitPrice,
          cost_price_snapshot: roundMoney(
            entry.poi.cost_price_snapshot,
            "cost",
          ).toFixed(2),
          discount_type: entry.line.discountType,
          discount_value: roundMoney(
            entry.line.discountValue,
            "discountValue",
          ).toFixed(2),
          discount_amount: lineCalc.discountAmount,
          tax_rate_id: entry.taxRateId,
          tax_rate_percent: lineCalc.taxRatePercent,
          tax_amount: lineCalc.taxAmount,
          line_subtotal: lineCalc.lineSubtotal,
          line_total: lineCalc.lineTotal,
          notes: entry.line.notes,
        };
      }),
    );

  if (itemsErr) {
    throw new DomainError(
      `Proforma created, but failed to insert items: ${itemsErr.message}`,
      "PROFORMA_ITEMS_FAILED",
      500,
    );
  }

  let finalProforma = created;
  if (input.initialStatus !== "draft") {
    const { data: finalized, error: finErr } = await supabase
      .from("proforma_invoices")
      .update({
        status: input.initialStatus,
        updated_by: session.user.id,
      })
      .eq("id", created.id)
      .eq("company_id", session.company.id)
      .select("*")
      .single<RawProformaRow>();

    if (finErr || !finalized) {
      throw new DomainError(
        `Proforma items saved, but failed to finalize status: ${finErr?.message ?? "unknown"}`,
        "PROFORMA_FINALIZE_FAILED",
        500,
      );
    }
    finalProforma = finalized;
  }

  await recordAuditLog(supabase, session, {
    entityType: "proforma_invoice",
    entityId: finalProforma.id,
    entityNumber: finalProforma.proforma_number,
    purchaseOrderId: po.id,
    action: "proforma.created",
    newValues: {
      proformaNumber: finalProforma.proforma_number,
      status: finalProforma.status,
      grandTotal: finalProforma.grand_total,
    },
  });

  return mapProformaRow(
    finalProforma,
    new Map([[po.id, po]]),
    new Map(),
    new Map(),
    new Map(),
  );
}

export async function transitionProformaStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ProformaInvoiceRecord> {
  const parsed = proformaTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Proforma status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("proforma_invoices")
    .select("*")
    .eq("id", input.proformaId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawProformaRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Proforma Invoice not found.");
  }

  assertProformaTransition(existing.status, input.nextStatus);

  if (input.nextStatus === "cancelled" && existing.status === "issued") {
    assertPermission(session, "document.cancel_final");
  } else {
    assertPermission(session, "invoice.manage");
  }

  if (input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }
  }

  const patch: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };
  if (input.nextStatus === "cancelled") {
    patch.cancelled_at = new Date().toISOString();
    patch.cancelled_by = session.user.id;
    patch.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("proforma_invoices")
    .update(patch)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawProformaRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Proforma status: ${updErr?.message ?? "unknown"}`,
      "PROFORMA_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "proforma_invoice",
    entityId: updated.id,
    entityNumber: updated.proforma_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `proforma.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapProformaRow(updated, new Map(), new Map(), new Map(), new Map());
}

/**
 * Converts an Issued Proforma Invoice into an official Final/Draft Invoice,
 * marking the Proforma as `converted` with `converted_invoice_id`.
 */
export async function convertProformaToInvoice(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<InvoiceRecord> {
  assertPermission(session, "invoice.manage");
  const parsed = convertProformaSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Proforma conversion input.",
    );
  }
  const input = parsed.data;

  const { data: pi, error: findErr } = await supabase
    .from("proforma_invoices")
    .select("*")
    .eq("id", input.proformaId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawProformaRow>();

  if (findErr || !pi) {
    throw new NotFoundError("Proforma Invoice not found.");
  }
  if (pi.status !== "issued") {
    throw new DocumentStateError(
      `Only 'issued' Proforma Invoices can be converted (current status: '${pi.status}').`,
    );
  }

  const { data: piItems } = await supabase
    .from("proforma_invoice_items")
    .select("*")
    .eq("proforma_invoice_id", pi.id)
    .eq("company_id", session.company.id)
    .order("line_no", { ascending: true })
    .returns<RawProformaItemRow[]>();

  const linkedItems = (piItems ?? []).filter(
    (i) => i.purchase_order_item_id !== null,
  );
  if (linkedItems.length === 0) {
    throw new ValidationError(
      "Proforma Invoice has no PO-linked line items to convert.",
    );
  }

  const createdInvoice = await createInvoice(supabase, session, {
    purchaseOrderId: pi.purchase_order_id,
    salesOrderId: pi.sales_order_id,
    proformaInvoiceId: pi.id,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate ?? undefined,
    paymentTermsLabel: pi.payment_terms_label,
    headerDiscountType: pi.discount_type,
    headerDiscountValue: Number(pi.discount_value),
    initialStatus: input.initialStatus,
    isOverride: input.isOverride,
    overrideReason: input.overrideReason,
    notes: input.notes ?? pi.notes,
    items: linkedItems.map((i) => ({
      purchaseOrderItemId: i.purchase_order_item_id!,
      proformaInvoiceItemId: i.id,
      quantity: Number(i.quantity),
      unitPrice: Number(i.unit_price),
      discountType: i.discount_type,
      discountValue: Number(i.discount_value),
      taxRateId: i.tax_rate_id,
      notes: i.notes,
    })),
  });

  await supabase
    .from("proforma_invoices")
    .update({
      status: "converted",
      converted_invoice_id: createdInvoice.id,
      updated_by: session.user.id,
    })
    .eq("id", pi.id)
    .eq("company_id", session.company.id);

  await recordAuditLog(supabase, session, {
    entityType: "proforma_invoice",
    entityId: pi.id,
    entityNumber: pi.proforma_number,
    purchaseOrderId: pi.purchase_order_id,
    action: "proforma.converted",
    oldValues: { status: "issued" },
    newValues: {
      status: "converted",
      convertedInvoiceId: createdInvoice.id,
      convertedInvoiceNumber: createdInvoice.invoiceNumber,
    },
  });

  return createdInvoice;
}

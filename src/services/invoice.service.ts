import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import {
  assertPermission,
  assertRoleOrPermission,
  hasPermission,
} from "@/lib/auth/permissions";
import {
  calculateDocumentTotals,
  calculateInvoiceFinancials,
  formatCurrency,
  roundMoney,
  roundQty,
  toDecimal,
} from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  ImmutableDocumentError,
  NotFoundError,
  PermissionDeniedError,
  QuantityExceededError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  invoiceCreateSchema,
  invoiceTransitionSchema,
  invoiceUpdateDraftSchema,
} from "@/lib/validators/invoice";
import { recordAuditLog } from "@/services/audit.service";
import { generateNextDocumentNumber } from "@/services/numbering.service";
import { listTaxInvoices } from "@/services/tax-invoice.service";
import type {
  AdjustmentNoteRecord,
  AdjustmentNoteStatus,
  BastStatus,
  DeliveryStatus,
  DiscountType,
  InvoiceDetailData,
  InvoiceLineItemRecord,
  InvoiceRecord,
  InvoiceStatus,
  PoItemInvoiceAvailability,
  PoStatus,
  ProductItemType,
  SalesOrderStatus,
  TaxCalculationMode,
  TaxInvoiceRecord,
  TransactionMismatchAlert,
  UserSessionContext,
} from "@/types/domain";

const INVOICE_ALLOWED_TRANSITIONS: Record<
  InvoiceStatus,
  readonly InvoiceStatus[]
> = {
  draft: ["issued", "cancelled"],
  issued: ["partially_paid", "paid", "overdue", "cancelled"],
  overdue: ["partially_paid", "paid", "cancelled"],
  partially_paid: ["paid", "overdue", "cancelled"],
  paid: [],
  cancelled: [],
};

const INVOICED_ALLOCATED_STATUSES = new Set<InvoiceStatus>([
  "issued",
  "partially_paid",
  "paid",
  "overdue",
]);

const DELIVERED_FOR_INVOICE_STATUSES = new Set<DeliveryStatus>([
  "delivered",
  "partial",
  "completed",
]);

const BAST_FOR_INVOICE_STATUSES = new Set<BastStatus>([
  "issued",
  "signed",
  "completed",
]);

export function assertInvoiceTransition(
  currentStatus: InvoiceStatus,
  nextStatus: InvoiceStatus,
): void {
  if (currentStatus === nextStatus) {
    throw new DocumentStateError(
      `Invoice is already in '${currentStatus}' status.`,
    );
  }
  const allowed = INVOICE_ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(nextStatus)) {
    throw new DocumentStateError(
      `Cannot transition Invoice from '${currentStatus}' to '${nextStatus}'.`,
    );
  }
}

export function addDaysToIsoDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + Math.max(0, Math.floor(days)));
  return dt.toISOString().slice(0, 10);
}

export interface PoItemBaseForInvoice {
  purchaseOrderItemId: string;
  lineNo: number;
  productId: string | null;
  skuSnapshot: string;
  productNameSnapshot: string;
  descriptionSnapshot: string | null;
  unitSnapshot: string;
  itemTypeSnapshot: ProductItemType;
  orderedQty: string | number;
  unitPrice: string | number;
  costPriceSnapshot: string | number;
  discountType: DiscountType;
  discountValue: string | number;
  taxRateId: string | null;
  taxRatePercent: string | number;
}

export interface DeliveryItemForInvoiceAvail {
  status: DeliveryStatus;
  purchaseOrderItemId: string;
  quantity: string | number;
}

export interface BastItemForInvoiceAvail {
  status: BastStatus;
  purchaseOrderItemId: string;
  quantity: string | number;
}

export interface ExistingInvoiceItemAllocation {
  invoiceId: string;
  status: InvoiceStatus;
  purchaseOrderItemId: string | null;
  quantity: string | number;
  unitPrice: string | number;
}

/**
 * Pure calculator computing PO-level deliverable vs invoiced quantities and prices per SKU.
 */
export function computePoInvoiceAvailability(
  poItems: readonly PoItemBaseForInvoice[],
  deliveryItems: readonly DeliveryItemForInvoiceAvail[],
  bastItems: readonly BastItemForInvoiceAvail[],
  existingInvoiceItems: readonly ExistingInvoiceItemAllocation[],
  options: {
    requireDeliveryBeforeInvoice?: boolean;
    excludeInvoiceId?: string;
  } = {},
): PoItemInvoiceAvailability[] {
  const requireDelivery = options.requireDeliveryBeforeInvoice ?? true;
  const deliveredMap = new Map<string, Decimal>();
  const bastMap = new Map<string, Decimal>();
  const invoicedMap = new Map<string, Decimal>();

  for (const row of deliveryItems) {
    if (!DELIVERED_FOR_INVOICE_STATUSES.has(row.status)) continue;
    const qty = toDecimal(row.quantity, "delivered_qty");
    deliveredMap.set(
      row.purchaseOrderItemId,
      (deliveredMap.get(row.purchaseOrderItemId) ?? new Decimal(0)).add(qty),
    );
  }

  for (const row of bastItems) {
    if (!BAST_FOR_INVOICE_STATUSES.has(row.status)) continue;
    const qty = toDecimal(row.quantity, "bast_qty");
    bastMap.set(
      row.purchaseOrderItemId,
      (bastMap.get(row.purchaseOrderItemId) ?? new Decimal(0)).add(qty),
    );
  }

  for (const row of existingInvoiceItems) {
    if (!row.purchaseOrderItemId) continue;
    if (options.excludeInvoiceId && row.invoiceId === options.excludeInvoiceId) {
      continue;
    }
    if (!INVOICED_ALLOCATED_STATUSES.has(row.status)) continue;
    const qty = toDecimal(row.quantity, "invoiced_qty");
    invoicedMap.set(
      row.purchaseOrderItemId,
      (invoicedMap.get(row.purchaseOrderItemId) ?? new Decimal(0)).add(qty),
    );
  }

  return poItems.map((poi) => {
    const ordered = roundQty(poi.orderedQty, "orderedQty");
    const delivered = roundQty(
      deliveredMap.get(poi.purchaseOrderItemId) ?? 0,
      "deliveredQty",
    );
    const bast = roundQty(
      bastMap.get(poi.purchaseOrderItemId) ?? 0,
      "bastQty",
    );
    const fulfilled =
      poi.itemTypeSnapshot === "service"
        ? Decimal.max(delivered, bast)
        : delivered;
    const invoiced = roundQty(
      invoicedMap.get(poi.purchaseOrderItemId) ?? 0,
      "invoicedQty",
    );

    const availOrdered = Decimal.max(new Decimal(0), ordered.sub(invoiced));
    const availDelivered = Decimal.max(new Decimal(0), fulfilled.sub(invoiced));
    const effective = requireDelivery
      ? Decimal.min(availOrdered, availDelivered)
      : availOrdered;

    return {
      purchaseOrderItemId: poi.purchaseOrderItemId,
      lineNo: poi.lineNo,
      productId: poi.productId,
      skuSnapshot: poi.skuSnapshot,
      productNameSnapshot: poi.productNameSnapshot,
      descriptionSnapshot: poi.descriptionSnapshot,
      unitSnapshot: poi.unitSnapshot,
      itemTypeSnapshot: poi.itemTypeSnapshot,
      orderedQty: ordered.toFixed(4),
      deliveredQty: delivered.toFixed(4),
      bastQty: bast.toFixed(4),
      fulfilledQty: fulfilled.toFixed(4),
      invoicedQty: invoiced.toFixed(4),
      availableOrderedQty: availOrdered.toFixed(4),
      availableDeliveredQty: availDelivered.toFixed(4),
      effectiveAvailableQty: effective.toFixed(4),
      poUnitPrice: roundMoney(poi.unitPrice, "poUnitPrice").toFixed(2),
      poCostPriceSnapshot: roundMoney(
        poi.costPriceSnapshot,
        "poCostPriceSnapshot",
      ).toFixed(2),
      poDiscountType: poi.discountType,
      poDiscountValue: roundMoney(
        poi.discountValue,
        "poDiscountValue",
      ).toFixed(2),
      poTaxRateId: poi.taxRateId,
      poTaxRatePercent: toDecimal(poi.taxRatePercent, "poTaxRatePercent").toFixed(
        4,
      ),
    };
  });
}

/**
 * Enforces Master Prompt Section 9 Invoice Quantity Validation and PO Price Snapshot lock.
 */
export function validateInvoiceQuantitiesAndPrices(
  requestedLines: readonly {
    purchaseOrderItemId: string;
    quantity: number;
    unitPrice?: number;
  }[],
  availabilityItems: readonly PoItemInvoiceAvailability[],
  options: {
    requireDeliveryBeforeInvoice: boolean;
    allowOverInvoiceWithOverride: boolean;
    isOverride: boolean;
    overrideReason?: string | null;
    canOverrideQty: boolean;
    canOverridePrice: boolean;
  },
): {
  qtyOverridden: boolean;
  priceOverridden: boolean;
  effectiveOverride: boolean;
} {
  const availMap = new Map(
    availabilityItems.map((item) => [item.purchaseOrderItemId, item]),
  );
  const seen = new Set<string>();
  let qtyOverridden = false;
  let priceOverridden = false;

  for (const line of requestedLines) {
    if (seen.has(line.purchaseOrderItemId)) {
      throw new ValidationError(
        "Duplicate PO item line is not allowed on a single Invoice.",
      );
    }
    seen.add(line.purchaseOrderItemId);

    const avail = availMap.get(line.purchaseOrderItemId);
    if (!avail) {
      throw new NotFoundError(
        `PO item ${line.purchaseOrderItemId} does not belong to this Customer PO.`,
      );
    }

    const reqQty = roundQty(line.quantity, "invoice_quantity");
    if (reqQty.lte(0)) {
      throw new ValidationError(
        `Invoice quantity must be greater than zero for SKU ${avail.skuSnapshot}.`,
      );
    }

    const limitQty = toDecimal(
      options.requireDeliveryBeforeInvoice
        ? avail.effectiveAvailableQty
        : avail.availableOrderedQty,
      "effectiveAvailableQty",
    );

    if (reqQty.gt(limitQty)) {
      qtyOverridden = true;
      if (!options.isOverride) {
        throw new QuantityExceededError(
          `Quantity invoice melebihi quantity yang tersedia berdasarkan transaksi (${avail.skuSnapshot}: diminta ${reqQty.toNumber()}, tersedia ${limitQty.toNumber()}).`,
          {
            purchaseOrderItemId: avail.purchaseOrderItemId,
            sku: avail.skuSnapshot,
            orderedQty: avail.orderedQty,
            fulfilledQty: avail.fulfilledQty,
            invoicedQty: avail.invoicedQty,
            availableQty: limitQty.toFixed(4),
            requestedQty: reqQty.toFixed(4),
          },
        );
      }
    }

    if (line.unitPrice !== undefined) {
      const reqPrice = roundMoney(line.unitPrice, "unitPrice");
      const poPrice = roundMoney(avail.poUnitPrice, "poUnitPrice");
      if (!reqPrice.eq(poPrice)) {
        priceOverridden = true;
        if (!options.canOverridePrice) {
          throw new PermissionDeniedError(
            "Modifying Invoice unit price from PO snapshot requires 'invoice.override_price' permission.",
          );
        }
        if (!options.isOverride) {
          throw new ValidationError(
            `Unit price differs from PO snapshot for SKU ${avail.skuSnapshot}. Enable Override and provide a reason.`,
          );
        }
      }
    }
  }

  if (qtyOverridden && options.isOverride) {
    if (!options.allowOverInvoiceWithOverride) {
      throw new ValidationError(
        "Company policy forbids billing above available delivered/ordered quantity.",
      );
    }
    if (!options.canOverrideQty) {
      throw new PermissionDeniedError(
        "Missing permission 'invoice.override_qty' to override invoice quantity validation.",
      );
    }
  }

  const effectiveOverride = options.isOverride && (qtyOverridden || priceOverridden);
  if (
    effectiveOverride &&
    (!options.overrideReason || options.overrideReason.trim().length < 5)
  ) {
    throw new ValidationError(
      "Override reason (at least 5 characters) is mandatory when overriding invoice rules.",
    );
  }

  return { qtyOverridden, priceOverridden, effectiveOverride };
}

/**
 * Evaluates MM-VAL-01, MM-QTY-01, and MM-PRICE-01 mismatch banners for PO/Invoice workspace.
 */
export function evaluatePoInvoiceMismatches(params: {
  poGrandTotal: string | number;
  netInvoicedTotal: string | number;
  availabilityItems: readonly PoItemInvoiceAvailability[];
  activeInvoiceItems: readonly {
    purchaseOrderItemId: string | null;
    unitPrice: string | number;
  }[];
}): TransactionMismatchAlert[] {
  const alerts: TransactionMismatchAlert[] = [];
  const poTotal = roundMoney(params.poGrandTotal, "poGrandTotal");
  const invTotal = roundMoney(params.netInvoicedTotal, "netInvoicedTotal");

  if (invTotal.gt(poTotal.add(1))) {
    const excess = invTotal.sub(poTotal);
    alerts.push({
      code: "MM-VAL-01",
      severity: "critical",
      message: `⚠️ Transaction mismatch detected: Nilai total tagihan (${formatCurrency(invTotal)}) melebihi nilai PO (${formatCurrency(poTotal)}) sebesar ${formatCurrency(excess)}.`,
    });
  }

  for (const item of params.availabilityItems) {
    const invQty = toDecimal(item.invoicedQty, "invoicedQty");
    const fulQty = toDecimal(item.fulfilledQty, "fulfilledQty");
    if (invQty.gt(fulQty)) {
      alerts.push({
        code: "MM-QTY-01",
        severity: "warning",
        message: `⚠️ Transaction mismatch detected: Qty ditagihkan (${invQty.toNumber()}) melebihi Qty terkirim/BAST (${fulQty.toNumber()}) untuk SKU ${item.skuSnapshot}.`,
      });
    }
  }

  const poPriceByItem = new Map(
    params.availabilityItems.map((i) => [
      i.purchaseOrderItemId,
      roundMoney(i.poUnitPrice, "poUnitPrice"),
    ]),
  );

  for (const ii of params.activeInvoiceItems) {
    if (!ii.purchaseOrderItemId) continue;
    const expectedPrice = poPriceByItem.get(ii.purchaseOrderItemId);
    if (
      expectedPrice &&
      !roundMoney(ii.unitPrice, "invoiceUnitPrice").eq(expectedPrice)
    ) {
      alerts.push({
        code: "MM-PRICE-01",
        severity: "warning",
        message:
          "⚠️ Transaction mismatch detected: Harga satuan pada dokumen hilir berbeda dari PO asal.",
      });
      break;
    }
  }

  return alerts;
}

interface RawInvoiceRow {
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
  pph23_rate_percent?: string | number | null;
  pph23_amount?: string | number | null;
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

interface RawInvoiceItemRow {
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

function mapInvoiceItemRow(row: RawInvoiceItemRow): InvoiceLineItemRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    invoiceId: row.invoice_id,
    purchaseOrderItemId: row.purchase_order_item_id,
    deliveryOrderItemId: row.delivery_order_item_id,
    bastItemId: row.bast_item_id,
    proformaInvoiceItemId: row.proforma_invoice_item_id,
    lineNo: row.line_no,
    productId: row.product_id,
    skuSnapshot: row.sku_snapshot,
    productNameSnapshot: row.product_name_snapshot,
    descriptionSnapshot: row.description_snapshot,
    unitSnapshot: row.unit_snapshot,
    quantity: toDecimal(row.quantity, "qty").toFixed(4),
    unitPrice: roundMoney(row.unit_price, "unit_price").toFixed(2),
    costPriceSnapshot: roundMoney(
      row.cost_price_snapshot,
      "cost_price_snapshot",
    ).toFixed(2),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "discount_value").toFixed(2),
    discountAmount: roundMoney(
      row.discount_amount,
      "discount_amount",
    ).toFixed(2),
    taxRateId: row.tax_rate_id,
    taxRatePercent: toDecimal(row.tax_rate_percent, "tax_rate_percent").toFixed(
      4,
    ),
    taxAmount: roundMoney(row.tax_amount, "tax_amount").toFixed(2),
    lineSubtotal: roundMoney(row.line_subtotal, "line_subtotal").toFixed(2),
    lineTotal: roundMoney(row.line_total, "line_total").toFixed(2),
    notes: row.notes,
  };
}

function mapInvoiceRow(
  row: RawInvoiceRow,
  maps: {
    poMap: Map<string, { po_number: string; external_po_number: string | null }>;
    soMap: Map<string, string>;
    sjMap: Map<string, string>;
    bastMap: Map<string, string>;
    piMap: Map<string, string>;
    reissuedMap: Map<string, string>;
    custMap: Map<string, { company_name: string; customer_code: string }>;
    contactMap: Map<string, string>;
    cnTotalByInv: Map<string, Decimal>;
    dnTotalByInv: Map<string, Decimal>;
    paidByInv: Map<string, Decimal>;
  },
): InvoiceRecord {
  const po = maps.poMap.get(row.purchase_order_id);
  const cust = maps.custMap.get(row.customer_id);
  const cnTotal = maps.cnTotalByInv.get(row.id) ?? new Decimal(0);
  const dnTotal = maps.dnTotalByInv.get(row.id) ?? new Decimal(0);
  const paidTotal = maps.paidByInv.get(row.id) ?? new Decimal(0);

  const fin = calculateInvoiceFinancials({
    originalTotal: row.grand_total,
    creditNoteTotal: cnTotal,
    debitNoteTotal: dnTotal,
    paidTotal,
    dueDate: row.due_date,
    currentStatus: row.status,
  });

  return {
    id: row.id,
    companyId: row.company_id,
    invoiceNumber: row.invoice_number,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    salesOrderId: row.sales_order_id,
    soNumber: row.sales_order_id ? (maps.soMap.get(row.sales_order_id) ?? null) : null,
    deliveryOrderId: row.delivery_order_id,
    sjNumber: row.delivery_order_id
      ? (maps.sjMap.get(row.delivery_order_id) ?? null)
      : null,
    bastId: row.bast_id,
    bastNumber: row.bast_id ? (maps.bastMap.get(row.bast_id) ?? null) : null,
    proformaInvoiceId: row.proforma_invoice_id,
    proformaNumber: row.proforma_invoice_id
      ? (maps.piMap.get(row.proforma_invoice_id) ?? null)
      : null,
    reissuedFromInvoiceId: row.reissued_from_invoice_id,
    reissuedFromInvoiceNumber: row.reissued_from_invoice_id
      ? (maps.reissuedMap.get(row.reissued_from_invoice_id) ?? null)
      : null,
    customerId: row.customer_id,
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    customerContactId: row.customer_contact_id,
    customerContactName: row.customer_contact_id
      ? (maps.contactMap.get(row.customer_contact_id) ?? null)
      : null,
    invoiceDate: row.invoice_date,
    dueDate: row.due_date,
    paymentTermsLabel: row.payment_terms_label,
    paymentTermsDays: row.payment_terms_days,
    currency: row.currency,
    subtotal: roundMoney(row.subtotal, "subtotal").toFixed(2),
    discountType: row.discount_type,
    discountValue: roundMoney(row.discount_value, "discount_value").toFixed(2),
    discountTotal: roundMoney(row.discount_total, "discount_total").toFixed(2),
    taxBase: roundMoney(row.tax_base, "tax_base").toFixed(2),
    taxTotal: roundMoney(row.tax_total, "tax_total").toFixed(2),
    grandTotal: roundMoney(row.grand_total, "grand_total").toFixed(2),
    pph23RatePercent: roundMoney(
      row.pph23_rate_percent ?? 0,
      "pph23_rate_percent",
    ).toFixed(2),
    pph23Amount: roundMoney(row.pph23_amount ?? 0, "pph23_amount").toFixed(2),
    status: row.status,
    effectiveStatus: fin.effectiveStatus,
    creditNoteTotal: fin.creditNoteTotal,
    debitNoteTotal: fin.debitNoteTotal,
    netInvoiceTotal: fin.netInvoiceTotal,
    paidTotal: fin.paidTotal,
    outstandingAmount: fin.outstandingAmount,
    isOverride: row.is_override,
    overrideReason: row.override_reason,
    overrideApprovedBy: row.override_approved_by,
    issuedAt: row.issued_at,
    notes: row.notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function fetchPoInvoiceContextInternal(
  supabase: SupabaseClient,
  companyId: string,
  purchaseOrderId: string,
  excludeInvoiceId?: string,
) {
  const [poRes, poItemsRes, dosRes, bastsRes, invsRes, settingsRes] =
    await Promise.all([
      supabase
        .from("purchase_orders")
        .select(
          "id, po_number, external_po_number, customer_id, customer_contact_id, payment_terms_label, payment_terms_days, currency, discount_type, discount_value, grand_total, status",
        )
        .eq("id", purchaseOrderId)
        .eq("company_id", companyId)
        .maybeSingle<{
          id: string;
          po_number: string;
          external_po_number: string | null;
          customer_id: string;
          customer_contact_id: string | null;
          payment_terms_label: string;
          payment_terms_days: number;
          currency: string;
          discount_type: DiscountType;
          discount_value: string | number;
          grand_total: string | number;
          status: PoStatus;
        }>(),
      supabase
        .from("purchase_order_items")
        .select(
          "id, line_no, product_id, sku_snapshot, product_name_snapshot, description_snapshot, unit_snapshot, item_type_snapshot, quantity, unit_price, cost_price_snapshot, discount_type, discount_value, tax_rate_id, tax_rate_percent",
        )
        .eq("company_id", companyId)
        .eq("purchase_order_id", purchaseOrderId)
        .order("line_no", { ascending: true })
        .returns<
          {
            id: string;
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
            tax_rate_id: string | null;
            tax_rate_percent: string | number;
          }[]
        >(),
      supabase
        .from("delivery_orders")
        .select("id, status")
        .eq("company_id", companyId)
        .eq("purchase_order_id", purchaseOrderId)
        .neq("status", "cancelled")
        .returns<{ id: string; status: DeliveryStatus }[]>(),
      supabase
        .from("bast")
        .select("id, status")
        .eq("company_id", companyId)
        .eq("purchase_order_id", purchaseOrderId)
        .neq("status", "cancelled")
        .returns<{ id: string; status: BastStatus }[]>(),
      supabase
        .from("invoices")
        .select("id, status, grand_total")
        .eq("company_id", companyId)
        .eq("purchase_order_id", purchaseOrderId)
        .neq("status", "cancelled")
        .returns<{ id: string; status: InvoiceStatus; grand_total: string | number }[]>(),
      supabase
        .from("settings")
        .select(
          "require_delivery_before_invoice, allow_over_invoice_with_override, tax_calculation_mode, default_tax_rate_id",
        )
        .eq("company_id", companyId)
        .maybeSingle<{
          require_delivery_before_invoice: boolean;
          allow_over_invoice_with_override: boolean;
          tax_calculation_mode: TaxCalculationMode;
          default_tax_rate_id: string | null;
        }>(),
    ]);

  if (poRes.error || !poRes.data) {
    throw new NotFoundError("Customer PO not found.");
  }

  const dos = dosRes.data ?? [];
  const basts = bastsRes.data ?? [];
  const invs = invsRes.data ?? [];

  const doStatusMap = new Map(dos.map((d) => [d.id, d.status]));
  const bastStatusMap = new Map(basts.map((b) => [b.id, b.status]));
  const invStatusMap = new Map(invs.map((i) => [i.id, i.status]));

  const [doiRes, biRes, iiRes, cnPoRes, dnPoRes] = await Promise.all([
    dos.length > 0
      ? supabase
          .from("delivery_order_items")
          .select("delivery_order_id, purchase_order_item_id, quantity")
          .eq("company_id", companyId)
          .in(
            "delivery_order_id",
            dos.map((d) => d.id),
          )
          .returns<
            {
              delivery_order_id: string;
              purchase_order_item_id: string;
              quantity: string | number;
            }[]
          >()
      : Promise.resolve({ data: [] }),
    basts.length > 0
      ? supabase
          .from("bast_items")
          .select("bast_id, purchase_order_item_id, quantity")
          .eq("company_id", companyId)
          .in(
            "bast_id",
            basts.map((b) => b.id),
          )
          .returns<
            {
              bast_id: string;
              purchase_order_item_id: string;
              quantity: string | number;
            }[]
          >()
      : Promise.resolve({ data: [] }),
    invs.length > 0
      ? supabase
          .from("invoice_items")
          .select("invoice_id, purchase_order_item_id, quantity, unit_price")
          .eq("company_id", companyId)
          .in(
            "invoice_id",
            invs.map((i) => i.id),
          )
          .returns<
            {
              invoice_id: string;
              purchase_order_item_id: string | null;
              quantity: string | number;
              unit_price: string | number;
            }[]
          >()
      : Promise.resolve({ data: [] }),
    supabase
      .from("credit_notes")
      .select("grand_total, status")
      .eq("company_id", companyId)
      .eq("purchase_order_id", purchaseOrderId)
      .in("status", ["issued", "applied"])
      .returns<{ grand_total: string | number; status: AdjustmentNoteStatus }[]>(),
    supabase
      .from("debit_notes")
      .select("grand_total, status")
      .eq("company_id", companyId)
      .eq("purchase_order_id", purchaseOrderId)
      .in("status", ["issued", "applied"])
      .returns<{ grand_total: string | number; status: AdjustmentNoteStatus }[]>(),
  ]);

  const requireDeliveryBeforeInvoice =
    settingsRes.data?.require_delivery_before_invoice ?? true;

  const deliveryItemRows: DeliveryItemForInvoiceAvail[] = (doiRes.data ?? []).map(
    (r) => ({
      status: doStatusMap.get(r.delivery_order_id) ?? "draft",
      purchaseOrderItemId: r.purchase_order_item_id,
      quantity: r.quantity,
    }),
  );

  const bastItemRows: BastItemForInvoiceAvail[] = (biRes.data ?? []).map(
    (r) => ({
      status: bastStatusMap.get(r.bast_id) ?? "draft",
      purchaseOrderItemId: r.purchase_order_item_id,
      quantity: r.quantity,
    }),
  );

  const invoiceItemRows: ExistingInvoiceItemAllocation[] = (iiRes.data ?? []).map(
    (r) => ({
      invoiceId: r.invoice_id,
      status: invStatusMap.get(r.invoice_id) ?? "draft",
      purchaseOrderItemId: r.purchase_order_item_id,
      quantity: r.quantity,
      unitPrice: r.unit_price,
    }),
  );

  const availabilityItems = computePoInvoiceAvailability(
    (poRes.data ? (poItemsRes.data ?? []) : []).map((p) => ({
      purchaseOrderItemId: p.id,
      lineNo: p.line_no,
      productId: p.product_id,
      skuSnapshot: p.sku_snapshot,
      productNameSnapshot: p.product_name_snapshot,
      descriptionSnapshot: p.description_snapshot,
      unitSnapshot: p.unit_snapshot,
      itemTypeSnapshot: p.item_type_snapshot,
      orderedQty: p.quantity,
      unitPrice: p.unit_price,
      costPriceSnapshot: p.cost_price_snapshot,
      discountType: p.discount_type,
      discountValue: p.discount_value,
      taxRateId: p.tax_rate_id,
      taxRatePercent: p.tax_rate_percent,
    })),
    deliveryItemRows,
    bastItemRows,
    invoiceItemRows,
    { requireDeliveryBeforeInvoice, excludeInvoiceId },
  );

  const finalizedInvoicesTotal = invs
    .filter((i) => INVOICED_ALLOCATED_STATUSES.has(i.status))
    .reduce((acc, i) => acc.add(toDecimal(i.grand_total, "inv_gt")), new Decimal(0));
  const cnTotal = (cnPoRes.data ?? []).reduce(
    (acc, c) => acc.add(toDecimal(c.grand_total, "cn_gt")),
    new Decimal(0),
  );
  const dnTotal = (dnPoRes.data ?? []).reduce(
    (acc, d) => acc.add(toDecimal(d.grand_total, "dn_gt")),
    new Decimal(0),
  );
  const netInvoicedTotal = finalizedInvoicesTotal.sub(cnTotal).add(dnTotal);

  const activeInvoiceItems = invoiceItemRows.filter((i) =>
    INVOICED_ALLOCATED_STATUSES.has(i.status),
  );

  const mismatches = evaluatePoInvoiceMismatches({
    poGrandTotal: poRes.data.grand_total,
    netInvoicedTotal: netInvoicedTotal.toFixed(2),
    availabilityItems,
    activeInvoiceItems,
  });

  return {
    po: poRes.data,
    poItems: poItemsRes.data ?? [],
    availabilityItems,
    mismatches,
    settings: {
      requireDeliveryBeforeInvoice,
      allowOverInvoiceWithOverride:
        settingsRes.data?.allow_over_invoice_with_override ?? true,
      taxCalculationMode:
        settingsRes.data?.tax_calculation_mode ?? "line_sum",
      defaultTaxRateId: settingsRes.data?.default_tax_rate_id ?? null,
    },
  };
}

export async function getPoInvoiceAvailability(
  supabase: SupabaseClient,
  session: UserSessionContext,
  purchaseOrderId: string,
) {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["invoice.manage"]);
  const ctx = await fetchPoInvoiceContextInternal(
    supabase,
    session.company.id,
    purchaseOrderId,
  );
  return {
    poNumber: ctx.po.po_number,
    poGrandTotal: roundMoney(ctx.po.grand_total, "poGrandTotal").toFixed(2),
    paymentTermsLabel: ctx.po.payment_terms_label,
    paymentTermsDays: ctx.po.payment_terms_days,
    requireDeliveryBeforeInvoice: ctx.settings.requireDeliveryBeforeInvoice,
    allowOverInvoiceWithOverride: ctx.settings.allowOverInvoiceWithOverride,
    items: ctx.availabilityItems,
    mismatches: ctx.mismatches,
  };
}

export interface ListInvoicesOptions {
  purchaseOrderId?: string;
  customerId?: string;
  status?: InvoiceStatus;
  search?: string;
}

export async function listInvoices(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListInvoicesOptions = {},
): Promise<InvoiceRecord[]> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["invoice.manage"]);

  let query = supabase
    .from("invoices")
    .select("*")
    .eq("company_id", session.company.id)
    .order("invoice_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.customerId) {
    query = query.eq("customer_id", options.customerId);
  }

  const { data: rows, error } = await query.returns<RawInvoiceRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load invoices: ${error.message}`,
      "INVOICE_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const invIds = list.map((i) => i.id);
  const poIds = Array.from(new Set(list.map((i) => i.purchase_order_id)));
  const custIds = Array.from(new Set(list.map((i) => i.customer_id)));

  const [posRes, custsRes, cnsRes, dnsRes, paysRes] = await Promise.all([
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
    supabase
      .from("credit_notes")
      .select("invoice_id, grand_total, status")
      .eq("company_id", session.company.id)
      .in("invoice_id", invIds)
      .in("status", ["issued", "applied"])
      .returns<{ invoice_id: string; grand_total: string | number }[]>(),
    supabase
      .from("debit_notes")
      .select("invoice_id, grand_total, status")
      .eq("company_id", session.company.id)
      .in("invoice_id", invIds)
      .in("status", ["issued", "applied"])
      .returns<{ invoice_id: string; grand_total: string | number }[]>(),
    supabase
      .from("payments")
      .select("invoice_id, amount, status")
      .eq("company_id", session.company.id)
      .in("invoice_id", invIds)
      .eq("status", "confirmed")
      .returns<{ invoice_id: string; amount: string | number }[]>(),
  ]);

  const cnTotalByInv = new Map<string, Decimal>();
  for (const c of cnsRes.data ?? []) {
    cnTotalByInv.set(
      c.invoice_id,
      (cnTotalByInv.get(c.invoice_id) ?? new Decimal(0)).add(
        toDecimal(c.grand_total, "cn"),
      ),
    );
  }

  const dnTotalByInv = new Map<string, Decimal>();
  for (const d of dnsRes.data ?? []) {
    dnTotalByInv.set(
      d.invoice_id,
      (dnTotalByInv.get(d.invoice_id) ?? new Decimal(0)).add(
        toDecimal(d.grand_total, "dn"),
      ),
    );
  }

  const paidByInv = new Map<string, Decimal>();
  for (const p of paysRes.data ?? []) {
    paidByInv.set(
      p.invoice_id,
      (paidByInv.get(p.invoice_id) ?? new Decimal(0)).add(
        toDecimal(p.amount, "pay"),
      ),
    );
  }

  const invNumMap = new Map(list.map((i) => [i.id, i.invoice_number]));
  let mapped = list.map((row) =>
    mapInvoiceRow(row, {
      poMap: new Map((posRes.data ?? []).map((p) => [p.id, p])),
      soMap: new Map(),
      sjMap: new Map(),
      bastMap: new Map(),
      piMap: new Map(),
      reissuedMap: invNumMap,
      custMap: new Map((custsRes.data ?? []).map((c) => [c.id, c])),
      contactMap: new Map(),
      cnTotalByInv,
      dnTotalByInv,
      paidByInv,
    }),
  );

  if (options.status) {
    mapped = mapped.filter((i) => i.effectiveStatus === options.status);
  }

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (i) =>
        i.invoiceNumber.toLowerCase().includes(search) ||
        i.poNumber.toLowerCase().includes(search) ||
        (i.externalPoNumber ?? "").toLowerCase().includes(search) ||
        i.customerName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

export async function getInvoiceDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  invoiceId: string,
): Promise<InvoiceDetailData> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["invoice.manage"]);

  const { data: row, error } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawInvoiceRow>();

  if (error || !row) {
    throw new NotFoundError("Invoice not found.");
  }

  const [
    itemsRes,
    poCtx,
    soRes,
    sjRes,
    bastRes,
    piRes,
    reissuedRes,
    custRes,
    contactRes,
    cnsRes,
    dnsRes,
    paysRes,
    taxInvoices,
  ] = await Promise.all([
    supabase
      .from("invoice_items")
      .select("*")
      .eq("invoice_id", row.id)
      .eq("company_id", session.company.id)
      .order("line_no", { ascending: true })
      .returns<RawInvoiceItemRow[]>(),
    fetchPoInvoiceContextInternal(
      supabase,
      session.company.id,
      row.purchase_order_id,
    ),
    row.sales_order_id
      ? supabase
          .from("sales_orders")
          .select("id, so_number")
          .eq("id", row.sales_order_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; so_number: string }>()
      : Promise.resolve({ data: null }),
    row.delivery_order_id
      ? supabase
          .from("delivery_orders")
          .select("id, sj_number")
          .eq("id", row.delivery_order_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; sj_number: string }>()
      : Promise.resolve({ data: null }),
    row.bast_id
      ? supabase
          .from("bast")
          .select("id, bast_number")
          .eq("id", row.bast_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; bast_number: string }>()
      : Promise.resolve({ data: null }),
    row.proforma_invoice_id
      ? supabase
          .from("proforma_invoices")
          .select("id, proforma_number")
          .eq("id", row.proforma_invoice_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; proforma_number: string }>()
      : Promise.resolve({ data: null }),
    row.reissued_from_invoice_id
      ? supabase
          .from("invoices")
          .select("id, invoice_number")
          .eq("id", row.reissued_from_invoice_id)
          .eq("company_id", session.company.id)
          .maybeSingle<{ id: string; invoice_number: string }>()
      : Promise.resolve({ data: null }),
    supabase
      .from("customers")
      .select(
        "id, company_name, customer_code, address, billing_address, npwp",
      )
      .eq("id", row.customer_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        company_name: string;
        customer_code: string;
        address: string | null;
        billing_address: string | null;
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
      .from("credit_notes")
      .select("*")
      .eq("company_id", session.company.id)
      .eq("invoice_id", row.id)
      .order("issue_date", { ascending: false })
      .returns<
        {
          id: string;
          company_id: string;
          credit_note_number: string;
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
        }[]
      >(),
    supabase
      .from("debit_notes")
      .select("*")
      .eq("company_id", session.company.id)
      .eq("invoice_id", row.id)
      .order("issue_date", { ascending: false })
      .returns<
        {
          id: string;
          company_id: string;
          debit_note_number: string;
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
        }[]
      >(),
    supabase
      .from("payments")
      .select("amount")
      .eq("company_id", session.company.id)
      .eq("invoice_id", row.id)
      .eq("status", "confirmed")
      .returns<{ amount: string | number }[]>(),
    listTaxInvoices(supabase, session, { invoiceId: row.id }),
  ]);

  const customerName = custRes.data?.company_name ?? "Customer";
  const customerCode = custRes.data?.customer_code ?? "";

  const creditNotes: AdjustmentNoteRecord[] = (cnsRes.data ?? []).map((c) => ({
    id: c.id,
    noteType: "credit_note",
    companyId: c.company_id,
    noteNumber: c.credit_note_number,
    purchaseOrderId: c.purchase_order_id,
    poNumber: poCtx.po.po_number,
    invoiceId: c.invoice_id,
    invoiceNumber: row.invoice_number,
    customerId: c.customer_id,
    customerName,
    customerCode,
    issueDate: c.issue_date,
    reason: c.reason,
    currency: c.currency,
    subtotal: roundMoney(c.subtotal, "cn_sub").toFixed(2),
    taxBase: roundMoney(c.tax_base, "cn_tb").toFixed(2),
    taxTotal: roundMoney(c.tax_total, "cn_tax").toFixed(2),
    grandTotal: roundMoney(c.grand_total, "cn_gt").toFixed(2),
    status: c.status,
    appliedAt: c.applied_at,
    notes: c.notes,
    cancelledAt: c.cancelled_at,
    cancellationReason: c.cancellation_reason,
    createdAt: c.created_at,
  }));

  const debitNotes: AdjustmentNoteRecord[] = (dnsRes.data ?? []).map((d) => ({
    id: d.id,
    noteType: "debit_note",
    companyId: d.company_id,
    noteNumber: d.debit_note_number,
    purchaseOrderId: d.purchase_order_id,
    poNumber: poCtx.po.po_number,
    invoiceId: d.invoice_id,
    invoiceNumber: row.invoice_number,
    customerId: d.customer_id,
    customerName,
    customerCode,
    issueDate: d.issue_date,
    reason: d.reason,
    currency: d.currency,
    subtotal: roundMoney(d.subtotal, "dn_sub").toFixed(2),
    taxBase: roundMoney(d.tax_base, "dn_tb").toFixed(2),
    taxTotal: roundMoney(d.tax_total, "dn_tax").toFixed(2),
    grandTotal: roundMoney(d.grand_total, "dn_gt").toFixed(2),
    status: d.status,
    appliedAt: d.applied_at,
    notes: d.notes,
    cancelledAt: d.cancelled_at,
    cancellationReason: d.cancellation_reason,
    createdAt: d.created_at,
  }));

  const activeCnSum = creditNotes
    .filter((c) => c.status === "issued" || c.status === "applied")
    .reduce((acc, c) => acc.add(toDecimal(c.grandTotal, "cn")), new Decimal(0));
  const activeDnSum = debitNotes
    .filter((d) => d.status === "issued" || d.status === "applied")
    .reduce((acc, d) => acc.add(toDecimal(d.grandTotal, "dn")), new Decimal(0));
  const paidSum = (paysRes.data ?? []).reduce(
    (acc, p) => acc.add(toDecimal(p.amount, "pay")),
    new Decimal(0),
  );

  const invoice = mapInvoiceRow(row, {
    poMap: new Map([[poCtx.po.id, poCtx.po]]),
    soMap: new Map(
      soRes.data ? [[soRes.data.id, soRes.data.so_number]] : [],
    ),
    sjMap: new Map(
      sjRes.data ? [[sjRes.data.id, sjRes.data.sj_number]] : [],
    ),
    bastMap: new Map(
      bastRes.data ? [[bastRes.data.id, bastRes.data.bast_number]] : [],
    ),
    piMap: new Map(
      piRes.data ? [[piRes.data.id, piRes.data.proforma_number]] : [],
    ),
    reissuedMap: new Map(
      reissuedRes.data
        ? [[reissuedRes.data.id, reissuedRes.data.invoice_number]]
        : [],
    ),
    custMap: new Map(
      custRes.data ? [[custRes.data.id, custRes.data]] : [],
    ),
    contactMap: new Map(
      contactRes.data ? [[contactRes.data.id, contactRes.data.name]] : [],
    ),
    cnTotalByInv: new Map([[row.id, activeCnSum]]),
    dnTotalByInv: new Map([[row.id, activeDnSum]]),
    paidByInv: new Map([[row.id, paidSum]]),
  });

  const mismatches: TransactionMismatchAlert[] = [...poCtx.mismatches];
  for (const ti of taxInvoices as TaxInvoiceRecord[]) {
    if (ti.status === "active" && ti.mismatch.hasMismatch && ti.mismatch.message) {
      mismatches.push({
        code: "MM-TAX-01",
        severity: "critical",
        message: `${ti.mismatch.message} (${ti.taxInvoiceNumber}: selisih DPP ${formatCurrency(ti.mismatch.dppDiff)}, PPN ${formatCurrency(ti.mismatch.ppnDiff)}).`,
      });
    }
  }

  return {
    invoice,
    items: (itemsRes.data ?? []).map(mapInvoiceItemRow),
    customerAddress: custRes.data?.address ?? null,
    customerBillingAddress: custRes.data?.billing_address ?? null,
    customerNpwp: custRes.data?.npwp ?? null,
    poGrandTotal: roundMoney(poCtx.po.grand_total, "poGrandTotal").toFixed(2),
    creditNotes,
    debitNotes,
    taxInvoices,
    poAvailability: poCtx.availabilityItems,
    mismatches,
  };
}

/**
 * Resolves invoice lines from PO snapshot items, validates quantity & price rules,
 * and computes exact canonical decimal totals.
 */
async function buildValidatedInvoiceLinesAndTotals(
  supabase: SupabaseClient,
  session: UserSessionContext,
  input: {
    purchaseOrderId: string;
    headerDiscountType?: DiscountType;
    headerDiscountValue?: number;
    isOverride: boolean;
    overrideReason?: string | null;
    items: {
      purchaseOrderItemId: string;
      deliveryOrderItemId?: string | null;
      bastItemId?: string | null;
      proformaInvoiceItemId?: string | null;
      quantity: number;
      unitPrice?: number;
      discountType?: DiscountType;
      discountValue?: number;
      taxRateId?: string | null;
      notes?: string | null;
    }[];
  },
  excludeInvoiceId?: string,
) {
  const ctx = await fetchPoInvoiceContextInternal(
    supabase,
    session.company.id,
    input.purchaseOrderId,
    excludeInvoiceId,
  );

  if (ctx.po.status === "received" || ctx.po.status === "cancelled") {
    throw new DocumentStateError(
      `Cannot invoice Customer PO ${ctx.po.po_number} with status '${ctx.po.status}'.`,
    );
  }

  const validation = validateInvoiceQuantitiesAndPrices(
    input.items,
    ctx.availabilityItems,
    {
      requireDeliveryBeforeInvoice: ctx.settings.requireDeliveryBeforeInvoice,
      allowOverInvoiceWithOverride: ctx.settings.allowOverInvoiceWithOverride,
      isOverride: input.isOverride,
      overrideReason: input.overrideReason,
      canOverrideQty: hasPermission(session, "invoice.override_qty"),
      canOverridePrice: hasPermission(session, "invoice.override_price"),
    },
  );

  const availMap = new Map(
    ctx.availabilityItems.map((i) => [i.purchaseOrderItemId, i]),
  );

  const requestedTaxIds = Array.from(
    new Set(
      input.items
        .map((i) => i.taxRateId ?? availMap.get(i.purchaseOrderItemId)?.poTaxRateId)
        .filter(Boolean) as string[],
    ),
  );
  if (ctx.settings.defaultTaxRateId) {
    requestedTaxIds.push(ctx.settings.defaultTaxRateId);
  }

  const { data: taxRateRows } =
    requestedTaxIds.length > 0
      ? await supabase
          .from("tax_rates")
          .select("id, rate_percent")
          .eq("company_id", session.company.id)
          .in("id", Array.from(new Set(requestedTaxIds)))
          .returns<{ id: string; rate_percent: string | number }[]>()
      : { data: [] };

  const taxMap = new Map(
    (taxRateRows ?? []).map((t) => [t.id, String(t.rate_percent)]),
  );

  const calcInputs = input.items.map((line) => {
    const avail = availMap.get(line.purchaseOrderItemId)!;
    const effectiveUnitPrice =
      line.unitPrice !== undefined ? line.unitPrice : Number(avail.poUnitPrice);
    const effectiveDiscountType = line.discountType ?? avail.poDiscountType;
    const effectiveDiscountValue =
      line.discountValue !== undefined
        ? line.discountValue
        : Number(avail.poDiscountValue);
    const resolvedTaxRateId =
      line.taxRateId !== undefined ? line.taxRateId : avail.poTaxRateId;
    const resolvedTaxPercent =
      resolvedTaxRateId && taxMap.has(resolvedTaxRateId)
        ? taxMap.get(resolvedTaxRateId)!
        : avail.poTaxRatePercent;

    return {
      avail,
      line,
      resolvedTaxRateId,
      calcInput: {
        quantity: line.quantity,
        unitPrice: effectiveUnitPrice,
        discountType: effectiveDiscountType,
        discountValue: effectiveDiscountValue,
        taxRatePercent: resolvedTaxPercent,
      },
    };
  });

  const headerDiscountType = input.headerDiscountType ?? ctx.po.discount_type;
  const headerDiscountValue =
    input.headerDiscountValue !== undefined
      ? input.headerDiscountValue
      : Number(ctx.po.discount_value);

  const headerTaxRatePercent =
    ctx.settings.defaultTaxRateId && taxMap.has(ctx.settings.defaultTaxRateId)
      ? taxMap.get(ctx.settings.defaultTaxRateId)!
      : (calcInputs[0]?.calcInput.taxRatePercent ?? "0");

  const totals = calculateDocumentTotals(
    calcInputs.map((c) => c.calcInput),
    {
      headerDiscountType,
      headerDiscountValue,
      taxCalculationMode: ctx.settings.taxCalculationMode,
      headerTaxRatePercent,
    },
  );

  const linesToInsert = calcInputs.map((entry, idx) => {
    const lineCalc = totals.lines[idx]!;
    return {
      purchase_order_item_id: entry.avail.purchaseOrderItemId,
      delivery_order_item_id: entry.line.deliveryOrderItemId ?? null,
      bast_item_id: entry.line.bastItemId ?? null,
      proforma_invoice_item_id: entry.line.proformaInvoiceItemId ?? null,
      line_no: idx + 1,
      product_id: entry.avail.productId,
      sku_snapshot: entry.avail.skuSnapshot,
      product_name_snapshot: entry.avail.productNameSnapshot,
      description_snapshot: entry.avail.descriptionSnapshot,
      unit_snapshot: entry.avail.unitSnapshot,
      quantity: lineCalc.quantity,
      unit_price: lineCalc.unitPrice,
      cost_price_snapshot: entry.avail.poCostPriceSnapshot,
      discount_type: entry.calcInput.discountType,
      discount_value: roundMoney(
        entry.calcInput.discountValue,
        "discountValue",
      ).toFixed(2),
      discount_amount: lineCalc.discountAmount,
      tax_rate_id: entry.resolvedTaxRateId,
      tax_rate_percent: lineCalc.taxRatePercent,
      tax_amount: lineCalc.taxAmount,
      line_subtotal: lineCalc.lineSubtotal,
      line_total: lineCalc.lineTotal,
      notes: entry.line.notes ?? null,
    };
  });

  return {
    ctx,
    validation,
    totals,
    headerDiscountType,
    headerDiscountValue,
    linesToInsert,
  };
}

/**
 * Computes PPh 23 withholding rate and amount (cannot exceed grandTotal).
 */
export function computeInvoicePph23(
  taxBase: string,
  grandTotal: string,
  ratePercent: number,
  explicitAmount?: number | null,
): { pph23RatePercent: string; pph23Amount: string } {
  const hasExplicit = explicitAmount !== undefined && explicitAmount !== null;
  if (ratePercent <= 0 && (!hasExplicit || explicitAmount <= 0)) {
    return { pph23RatePercent: "0.00", pph23Amount: "0.00" };
  }
  const effectiveRate = ratePercent > 0 ? ratePercent : 2;
  const computedAmount = hasExplicit
    ? roundMoney(explicitAmount, "pph23Amount")
    : roundMoney(
        toDecimal(taxBase, "taxBase").mul(effectiveRate).div(100),
        "pph23Amount",
      );
  if (computedAmount.gt(toDecimal(grandTotal, "grandTotal"))) {
    throw new ValidationError(
      "Potongan PPh 23 cannot exceed Invoice Grand Total.",
    );
  }
  return {
    pph23RatePercent: roundMoney(effectiveRate, "pph23RatePercent").toFixed(2),
    pph23Amount: computedAmount.toFixed(2),
  };
}

export async function createInvoice(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<InvoiceRecord> {
  assertPermission(session, "invoice.manage");
  const parsed = invoiceCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Invoice input.",
    );
  }
  const input = parsed.data;

  const computed = await buildValidatedInvoiceLinesAndTotals(
    supabase,
    session,
    input,
  );
  const po = computed.ctx.po;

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
        "Selected Sales Order is invalid or does not belong to this PO.",
      );
    }
  }

  if (input.deliveryOrderId) {
    const { data: sj } = await supabase
      .from("delivery_orders")
      .select("id, purchase_order_id, status")
      .eq("id", input.deliveryOrderId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        purchase_order_id: string;
        status: DeliveryStatus;
      }>();
    if (!sj || sj.purchase_order_id !== po.id || sj.status === "cancelled") {
      throw new ValidationError(
        "Selected Surat Jalan is invalid or does not belong to this PO.",
      );
    }
  }

  if (input.bastId) {
    const { data: bast } = await supabase
      .from("bast")
      .select("id, purchase_order_id, status")
      .eq("id", input.bastId)
      .eq("company_id", session.company.id)
      .maybeSingle<{
        id: string;
        purchase_order_id: string;
        status: BastStatus;
      }>();
    if (!bast || bast.purchase_order_id !== po.id || bast.status === "cancelled") {
      throw new ValidationError(
        "Selected BAST is invalid or does not belong to this PO.",
      );
    }
  }

  const termsDays = input.paymentTermsDays ?? po.payment_terms_days ?? 30;
  const termsLabel = input.paymentTermsLabel ?? po.payment_terms_label ?? "NET 30";
  const dueDate =
    input.dueDate ?? addDaysToIsoDate(input.invoiceDate, termsDays);

  if (dueDate < input.invoiceDate) {
    throw new ValidationError("Due date cannot precede invoice date.");
  }

  const invoiceNumber = await generateNextDocumentNumber(
    supabase,
    session,
    "INV",
    input.invoiceDate,
  );

  const nowIso = new Date().toISOString();
  const isEffectiveOverride = computed.validation.effectiveOverride;

  const { data: createdHeader, error: headerErr } = await supabase
    .from("invoices")
    .insert({
      company_id: session.company.id,
      invoice_number: invoiceNumber,
      purchase_order_id: po.id,
      sales_order_id: input.salesOrderId,
      delivery_order_id: input.deliveryOrderId,
      bast_id: input.bastId,
      proforma_invoice_id: input.proformaInvoiceId,
      reissued_from_invoice_id: input.reissuedFromInvoiceId,
      customer_id: po.customer_id,
      customer_contact_id: input.customerContactId ?? po.customer_contact_id,
      invoice_date: input.invoiceDate,
      due_date: dueDate,
      payment_terms_label: termsLabel,
      payment_terms_days: termsDays,
      currency: po.currency,
      subtotal: computed.totals.subtotal,
      discount_type: computed.headerDiscountType,
      discount_value: roundMoney(
        computed.headerDiscountValue,
        "headerDiscountValue",
      ).toFixed(2),
      discount_total: computed.totals.discountTotal,
      tax_base: computed.totals.taxBase,
      tax_total: computed.totals.taxTotal,
      grand_total: computed.totals.grandTotal,
      ...(() => {
        const pph = computeInvoicePph23(
          computed.totals.taxBase,
          computed.totals.grandTotal,
          input.pph23RatePercent ?? 0,
          input.pph23Amount,
        );
        return {
          pph23_rate_percent: pph.pph23RatePercent,
          pph23_amount: pph.pph23Amount,
        };
      })(),
      status: "draft",
      is_override: isEffectiveOverride,
      override_reason: isEffectiveOverride ? input.overrideReason : null,
      override_approved_by: isEffectiveOverride ? session.user.id : null,
      override_approved_at: isEffectiveOverride ? nowIso : null,
      issued_at: null,
      issued_by: null,
      notes: input.notes,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawInvoiceRow>();

  if (headerErr || !createdHeader) {
    throw new DomainError(
      `Failed to create Invoice: ${headerErr?.message ?? "unknown"}`,
      "INVOICE_CREATE_FAILED",
      500,
    );
  }

  const { error: itemsErr } = await supabase.from("invoice_items").insert(
    computed.linesToInsert.map((line) => ({
      company_id: session.company.id,
      invoice_id: createdHeader.id,
      ...line,
    })),
  );

  if (itemsErr) {
    throw new DomainError(
      `Invoice saved, but failed to save items: ${itemsErr.message}`,
      "INVOICE_ITEMS_CREATE_FAILED",
      500,
    );
  }

  let finalHeader = createdHeader;
  if (input.initialStatus === "issued") {
    const { data: issuedHeader, error: issueErr } = await supabase
      .from("invoices")
      .update({
        status: "issued",
        issued_at: nowIso,
        issued_by: session.user.id,
        updated_by: session.user.id,
      })
      .eq("id", createdHeader.id)
      .eq("company_id", session.company.id)
      .select("*")
      .single<RawInvoiceRow>();

    if (issueErr || !issuedHeader) {
      throw new DomainError(
        `Invoice items saved, but failed to finalize Invoice status: ${issueErr?.message ?? "unknown"}`,
        "INVOICE_ISSUE_FAILED",
        500,
      );
    }
    finalHeader = issuedHeader;
  }

  const auditAction = computed.validation.priceOverridden
    ? "invoice.price_override"
    : isEffectiveOverride
      ? "invoice.created_with_override"
      : "invoice.created";

  await recordAuditLog(supabase, session, {
    entityType: "invoice",
    entityId: finalHeader.id,
    entityNumber: finalHeader.invoice_number,
    purchaseOrderId: po.id,
    action: auditAction,
    newValues: {
      invoiceNumber: finalHeader.invoice_number,
      status: finalHeader.status,
      grandTotal: finalHeader.grand_total,
      isOverride: isEffectiveOverride,
      qtyOverridden: computed.validation.qtyOverridden,
      priceOverridden: computed.validation.priceOverridden,
    },
    reason: isEffectiveOverride ? input.overrideReason : null,
  });

  return mapInvoiceRow(finalHeader, {
    poMap: new Map([[po.id, po]]),
    soMap: new Map(),
    sjMap: new Map(),
    bastMap: new Map(),
    piMap: new Map(),
    reissuedMap: new Map(),
    custMap: new Map(),
    contactMap: new Map(),
    cnTotalByInv: new Map(),
    dnTotalByInv: new Map(),
    paidByInv: new Map(),
  });
}

/**
 * Updates a Draft invoice only. Finalized invoices are strictly immutable (use Cancel+Reissue or CN/DN).
 */
export async function updateInvoiceDraft(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<InvoiceRecord> {
  assertPermission(session, "invoice.manage");
  const parsed = invoiceUpdateDraftSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Invoice draft update input.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", input.invoiceId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawInvoiceRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Invoice not found.");
  }
  if (existing.status !== "draft") {
    throw new ImmutableDocumentError(
      `Invoice ${existing.invoice_number} is finalized ('${existing.status}') and cannot be edited directly. Use Credit Note, Debit Note, or Cancel & Reissue.`,
    );
  }
  if (existing.purchase_order_id !== input.purchaseOrderId) {
    throw new ValidationError("Cannot change Customer PO of an existing Invoice.");
  }

  const computed = await buildValidatedInvoiceLinesAndTotals(
    supabase,
    session,
    input,
    existing.id,
  );

  const termsDays =
    input.paymentTermsDays ?? existing.payment_terms_days ?? 30;
  const termsLabel =
    input.paymentTermsLabel ?? existing.payment_terms_label;
  const dueDate =
    input.dueDate ?? addDaysToIsoDate(input.invoiceDate, termsDays);
  if (dueDate < input.invoiceDate) {
    throw new ValidationError("Due date cannot precede invoice date.");
  }

  const { error: delItemsErr } = await supabase
    .from("invoice_items")
    .delete()
    .eq("invoice_id", existing.id)
    .eq("company_id", session.company.id);

  if (delItemsErr) {
    throw new DomainError(
      `Failed to replace draft invoice items: ${delItemsErr.message}`,
      "INVOICE_UPDATE_FAILED",
      500,
    );
  }

  const { error: insItemsErr } = await supabase.from("invoice_items").insert(
    computed.linesToInsert.map((line) => ({
      company_id: session.company.id,
      invoice_id: existing.id,
      ...line,
    })),
  );

  if (insItemsErr) {
    throw new DomainError(
      `Failed to save updated invoice items: ${insItemsErr.message}`,
      "INVOICE_UPDATE_FAILED",
      500,
    );
  }

  const nowIso = new Date().toISOString();
  const isOverride = computed.validation.effectiveOverride;

  const { data: updated, error: updErr } = await supabase
    .from("invoices")
    .update({
      invoice_date: input.invoiceDate,
      due_date: dueDate,
      payment_terms_label: termsLabel,
      payment_terms_days: termsDays,
      subtotal: computed.totals.subtotal,
      discount_type: computed.headerDiscountType,
      discount_value: roundMoney(
        computed.headerDiscountValue,
        "headerDiscountValue",
      ).toFixed(2),
      discount_total: computed.totals.discountTotal,
      tax_base: computed.totals.taxBase,
      tax_total: computed.totals.taxTotal,
      grand_total: computed.totals.grandTotal,
      ...(() => {
        const pph = computeInvoicePph23(
          computed.totals.taxBase,
          computed.totals.grandTotal,
          input.pph23RatePercent ?? 0,
          input.pph23Amount,
        );
        return {
          pph23_rate_percent: pph.pph23RatePercent,
          pph23_amount: pph.pph23Amount,
        };
      })(),
      status: input.initialStatus,
      is_override: isOverride,
      override_reason: isOverride ? input.overrideReason : null,
      override_approved_by: isOverride ? session.user.id : null,
      override_approved_at: isOverride ? nowIso : null,
      issued_at: input.initialStatus === "issued" ? nowIso : null,
      issued_by: input.initialStatus === "issued" ? session.user.id : null,
      notes: input.notes,
      updated_by: session.user.id,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawInvoiceRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update draft invoice: ${updErr?.message ?? "unknown"}`,
      "INVOICE_UPDATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "invoice",
    entityId: updated.id,
    entityNumber: updated.invoice_number,
    purchaseOrderId: updated.purchase_order_id,
    action: "invoice.updated",
    oldValues: {
      grandTotal: existing.grand_total,
      status: existing.status,
    },
    newValues: {
      grandTotal: updated.grand_total,
      status: updated.status,
    },
  });

  return mapInvoiceRow(updated, {
    poMap: new Map([[computed.ctx.po.id, computed.ctx.po]]),
    soMap: new Map(),
    sjMap: new Map(),
    bastMap: new Map(),
    piMap: new Map(),
    reissuedMap: new Map(),
    custMap: new Map(),
    contactMap: new Map(),
    cnTotalByInv: new Map(),
    dnTotalByInv: new Map(),
    paidByInv: new Map(),
  });
}

export async function transitionInvoiceStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<InvoiceRecord> {
  const parsed = invoiceTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Invoice status transition.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", input.invoiceId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawInvoiceRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Invoice not found.");
  }

  assertInvoiceTransition(existing.status, input.nextStatus);

  if (input.nextStatus === "cancelled" && existing.status !== "draft") {
    assertPermission(session, "document.cancel_final");
  } else {
    assertPermission(session, "invoice.manage");
  }

  if (existing.status === "draft" && input.nextStatus === "issued") {
    const [{ data: invItems }, ctx] = await Promise.all([
      supabase
        .from("invoice_items")
        .select("purchase_order_item_id, quantity, unit_price")
        .eq("invoice_id", existing.id)
        .eq("company_id", session.company.id)
        .returns<
          {
            purchase_order_item_id: string | null;
            quantity: string | number;
            unit_price: string | number;
          }[]
        >(),
      fetchPoInvoiceContextInternal(
        supabase,
        session.company.id,
        existing.purchase_order_id,
        existing.id,
      ),
    ]);

    const poLinkedLines = (invItems ?? [])
      .filter((i) => i.purchase_order_item_id !== null)
      .map((i) => ({
        purchaseOrderItemId: i.purchase_order_item_id!,
        quantity: Number(i.quantity),
        unitPrice: Number(i.unit_price),
      }));

    if (poLinkedLines.length > 0) {
      validateInvoiceQuantitiesAndPrices(poLinkedLines, ctx.availabilityItems, {
        requireDeliveryBeforeInvoice: ctx.settings.requireDeliveryBeforeInvoice,
        allowOverInvoiceWithOverride: ctx.settings.allowOverInvoiceWithOverride,
        isOverride: existing.is_override,
        overrideReason: existing.override_reason,
        canOverrideQty: hasPermission(session, "invoice.override_qty"),
        canOverridePrice: hasPermission(session, "invoice.override_price"),
      });
    }
  }

  if (input.nextStatus === "cancelled") {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new ValidationError(
        "Provide a cancellation reason (at least 5 characters).",
      );
    }

    const [payRes, taxRes, cnRes, dnRes] = await Promise.all([
      supabase
        .from("payments")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("invoice_id", existing.id)
        .eq("status", "confirmed"),
      supabase
        .from("tax_invoices")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("invoice_id", existing.id)
        .eq("status", "active"),
      supabase
        .from("credit_notes")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("invoice_id", existing.id)
        .in("status", ["issued", "applied"]),
      supabase
        .from("debit_notes")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.company.id)
        .eq("invoice_id", existing.id)
        .in("status", ["issued", "applied"]),
    ]);

    if ((payRes.count ?? 0) > 0) {
      throw new DocumentStateError(
        "Cannot cancel Invoice with confirmed Payments. Reverse payments first.",
      );
    }
    if ((taxRes.count ?? 0) > 0) {
      throw new DocumentStateError(
        "Cannot cancel Invoice while an active Faktur Pajak is linked. Void/cancel the Faktur Pajak first.",
      );
    }
    if ((cnRes.count ?? 0) > 0 || (dnRes.count ?? 0) > 0) {
      throw new DocumentStateError(
        "Cannot cancel Invoice while active Credit Notes or Debit Notes are applied.",
      );
    }
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: input.nextStatus,
    updated_by: session.user.id,
  };

  if (input.nextStatus === "issued") {
    patch.issued_at = existing.issued_at ?? nowIso;
    patch.issued_by = session.user.id;
  } else if (input.nextStatus === "cancelled") {
    patch.cancelled_at = nowIso;
    patch.cancelled_by = session.user.id;
    patch.cancellation_reason = input.reason;
  }

  const { data: updated, error: updErr } = await supabase
    .from("invoices")
    .update(patch)
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawInvoiceRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to update Invoice status: ${updErr?.message ?? "unknown"}`,
      "INVOICE_STATUS_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "invoice",
    entityId: updated.id,
    entityNumber: updated.invoice_number,
    purchaseOrderId: updated.purchase_order_id,
    action: `invoice.status_${input.nextStatus}`,
    oldValues: { status: existing.status },
    newValues: { status: updated.status },
    reason: input.reason ?? null,
  });

  return mapInvoiceRow(updated, {
    poMap: new Map(),
    soMap: new Map(),
    sjMap: new Map(),
    bastMap: new Map(),
    piMap: new Map(),
    reissuedMap: new Map(),
    custMap: new Map(),
    contactMap: new Map(),
    cnTotalByInv: new Map(),
    dnTotalByInv: new Map(),
    paidByInv: new Map(),
  });
}

/**
 * Rule 5.3: Official Cancel + Reissue replacement flow from a cancelled Invoice.
 */
export async function reissueCancelledInvoice(
  supabase: SupabaseClient,
  session: UserSessionContext,
  cancelledInvoiceId: string,
  invoiceDate?: string,
): Promise<InvoiceRecord> {
  assertPermission(session, "invoice.manage");

  const { data: oldInv, error } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", cancelledInvoiceId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawInvoiceRow>();

  if (error || !oldInv) {
    throw new NotFoundError("Source cancelled Invoice not found.");
  }
  if (oldInv.status !== "cancelled") {
    throw new DocumentStateError(
      `Only cancelled invoices can be reissued (current status: '${oldInv.status}').`,
    );
  }

  const { data: oldItems } = await supabase
    .from("invoice_items")
    .select("*")
    .eq("invoice_id", oldInv.id)
    .eq("company_id", session.company.id)
    .order("line_no", { ascending: true })
    .returns<RawInvoiceItemRow[]>();

  const targetDate = invoiceDate ?? new Date().toISOString().slice(0, 10);

  return createInvoice(supabase, session, {
    purchaseOrderId: oldInv.purchase_order_id,
    salesOrderId: oldInv.sales_order_id,
    deliveryOrderId: oldInv.delivery_order_id,
    bastId: oldInv.bast_id,
    proformaInvoiceId: oldInv.proforma_invoice_id,
    reissuedFromInvoiceId: oldInv.id,
    customerContactId: oldInv.customer_contact_id,
    invoiceDate: targetDate,
    paymentTermsLabel: oldInv.payment_terms_label,
    paymentTermsDays: oldInv.payment_terms_days,
    headerDiscountType: oldInv.discount_type,
    headerDiscountValue: Number(oldInv.discount_value),
    pph23RatePercent: Number(oldInv.pph23_rate_percent ?? 0),
    pph23Amount:
      Number(oldInv.pph23_rate_percent ?? 0) > 0
        ? Number(oldInv.pph23_amount ?? 0)
        : null,
    initialStatus: "draft",
    isOverride: oldInv.is_override,
    overrideReason: oldInv.is_override
      ? (oldInv.override_reason ?? `Reissue from ${oldInv.invoice_number}`)
      : null,
    notes: oldInv.notes
      ? `Reissue of ${oldInv.invoice_number} — ${oldInv.notes}`
      : `Reissue of cancelled ${oldInv.invoice_number}`,
    items: (oldItems ?? [])
      .filter((i) => i.purchase_order_item_id !== null)
      .map((i) => ({
        purchaseOrderItemId: i.purchase_order_item_id!,
        deliveryOrderItemId: i.delivery_order_item_id,
        bastItemId: i.bast_item_id,
        proformaInvoiceItemId: i.proforma_invoice_item_id,
        quantity: Number(i.quantity),
        unitPrice: Number(i.unit_price),
        discountType: i.discount_type,
        discountValue: Number(i.discount_value),
        taxRateId: i.tax_rate_id,
        notes: i.notes,
      })),
  });
}

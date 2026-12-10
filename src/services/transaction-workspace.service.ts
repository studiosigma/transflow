import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import {
  assertRoleOrPermission,
  canViewPricing,
} from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import {
  DomainError,
  NotFoundError,
  PermissionDeniedError,
} from "@/lib/errors/domain-errors";
import { listDocumentCenterItems } from "@/services/document-center.service";
import type {
  TransactionLifecycleStage,
  TransactionTimelineEvent,
  TransactionWorkspaceDetail,
  TransactionWorkspaceItemProgress,
  TransactionWorkspaceSummary,
  UserSessionContext,
} from "@/types/domain";

function assertWorkspaceAccess(session: UserSessionContext) {
  assertRoleOrPermission(
    session,
    ["admin", "sales", "finance"],
    ["po.manage", "quotation.manage", "invoice.manage"],
  );
  if (!canViewPricing(session)) {
    throw new PermissionDeniedError(
      "Warehouse role cannot access the Transaction Workspace.",
    );
  }
}

function moneyStr(value: Decimal.Value): string {
  return roundMoney(value).toFixed(2);
}

interface RawPoRow {
  id: string;
  company_id: string;
  po_number: string;
  external_po_number: string | null;
  customer_id: string;
  customer_contact_id: string | null;
  quotation_id: string | null;
  po_date: string;
  expected_delivery_date: string | null;
  status: string;
  currency: string;
  subtotal: string | number;
  discount_total: string | number;
  tax_total: string | number;
  grand_total: string | number;
  notes: string | null;
  created_at: string;
}

interface RawPoItemRow {
  id: string;
  purchase_order_id: string;
  line_no: number;
  sku_snapshot: string | null;
  product_name_snapshot: string;
  unit_snapshot: string;
  quantity: string | number;
  unit_price: string | number;
  line_total: string | number;
}

export interface ListTransactionWorkspaceFilters {
  search?: string;
  status?: string;
  limit?: number;
}

export async function listTransactionWorkspaceSummaries(
  supabase: SupabaseClient,
  session: UserSessionContext,
  filters: ListTransactionWorkspaceFilters = {},
): Promise<TransactionWorkspaceSummary[]> {
  assertWorkspaceAccess(session);

  const companyId = session.company.id;
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 250);

  let poQuery = supabase
    .from("purchase_orders")
    .select("*")
    .eq("company_id", companyId)
    .order("po_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (filters.status && filters.status !== "all") {
    poQuery = poQuery.eq("status", filters.status);
  }

  const { data: poRows, error: poError } = await poQuery.returns<RawPoRow[]>();
  if (poError) {
    throw new DomainError(
      `Failed to load transactions: ${poError.message}`,
      "TRANSACTION_WORKSPACE_LIST_FAILED",
      500,
    );
  }

  const pos = poRows ?? [];
  if (pos.length === 0) return [];

  const poIds = pos.map((p) => p.id);
  const customerIds = Array.from(new Set(pos.map((p) => p.customer_id)));

  const [
    custRes,
    poItemsRes,
    soRes,
    prRes,
    sjRes,
    sjItemsRes,
    bastRes,
    pfRes,
    invRes,
    fpRes,
    payRes,
    kwRes,
    docRes,
  ] = await Promise.all([
    supabase
      .from("customers")
      .select("id, company_name")
      .eq("company_id", companyId)
      .in("id", customerIds)
      .returns<{ id: string; company_name: string }[]>(),
    supabase
      .from("purchase_order_items")
      .select("id, purchase_order_id, quantity")
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; quantity: string | number }[]>(),
    supabase
      .from("sales_orders")
      .select("id, purchase_order_id, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; status: string }[]>(),
    supabase
      .from("purchase_requests")
      .select("id, purchase_order_id, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; status: string }[]>(),
    supabase
      .from("delivery_orders")
      .select("id, purchase_order_id, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; status: string }[]>(),
    supabase
      .from("delivery_order_items")
      .select("delivery_order_id, purchase_order_item_id, quantity")
      .returns<
        {
          delivery_order_id: string;
          purchase_order_item_id: string;
          quantity: string | number;
        }[]
      >(),
    supabase
      .from("bast")
      .select("id, purchase_order_id, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; status: string }[]>(),
    supabase
      .from("proforma_invoices")
      .select("id, purchase_order_id, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; status: string }[]>(),
    supabase
      .from("invoices")
      .select("id, purchase_order_id, grand_total, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<
        {
          id: string;
          purchase_order_id: string;
          grand_total: string | number;
          status: string;
        }[]
      >(),
    supabase
      .from("tax_invoices")
      .select("id, purchase_order_id, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; status: string }[]>(),
    supabase
      .from("payments")
      .select("id, purchase_order_id, amount, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<
        {
          id: string;
          purchase_order_id: string;
          amount: string | number;
          status: string;
        }[]
      >(),
    supabase
      .from("receipts")
      .select("id, purchase_order_id, status")
      .eq("company_id", companyId)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string; status: string }[]>(),
    supabase
      .from("documents")
      .select("id, purchase_order_id")
      .eq("company_id", companyId)
      .eq("is_archived", false)
      .in("purchase_order_id", poIds)
      .returns<{ id: string; purchase_order_id: string | null }[]>(),
  ]);

  const custMap = new Map(
    (custRes.data ?? []).map((c) => [c.id, c.company_name]),
  );

  const activeDeliveryPoMap = new Map<string, string>();
  for (const d of sjRes.data ?? []) {
    if (d.status !== "cancelled") {
      activeDeliveryPoMap.set(d.id, d.purchase_order_id);
    }
  }

  const orderedQtyByPo = new Map<string, Decimal>();
  for (const item of poItemsRes.data ?? []) {
    const prev = orderedQtyByPo.get(item.purchase_order_id) ?? new Decimal(0);
    orderedQtyByPo.set(item.purchase_order_id, prev.plus(toDecimal(item.quantity)));
  }

  const deliveredQtyByPo = new Map<string, Decimal>();
  for (const dItem of sjItemsRes.data ?? []) {
    const poId = activeDeliveryPoMap.get(dItem.delivery_order_id);
    if (!poId) continue;
    const prev = deliveredQtyByPo.get(poId) ?? new Decimal(0);
    deliveredQtyByPo.set(poId, prev.plus(toDecimal(dItem.quantity)));
  }

  let summaries: TransactionWorkspaceSummary[] = pos.map((po) => {
    const sos = (soRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const prs = (prRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const sjs = (sjRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const basts = (bastRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const pfs = (pfRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const invs = (invRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const fps = (fpRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const pays = (payRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status === "confirmed",
    );
    const kws = (kwRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id && x.status !== "cancelled",
    );
    const docs = (docRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id,
    );

    const invoicedTotal = invs.reduce(
      (acc, i) => acc.plus(toDecimal(i.grand_total)),
      new Decimal(0),
    );
    const paidTotal = pays.reduce(
      (acc, p) => acc.plus(toDecimal(p.amount)),
      new Decimal(0),
    );
    const outstandingTotal = Decimal.max(
      0,
      invoicedTotal.minus(paidTotal),
    );

    const orderedQty = orderedQtyByPo.get(po.id) ?? new Decimal(0);
    const deliveredQty = deliveredQtyByPo.get(po.id) ?? new Decimal(0);
    const fulfillmentPct = orderedQty.gt(0)
      ? Math.min(
          100,
          Math.round(deliveredQty.div(orderedQty).mul(100).toNumber()),
        )
      : 0;

    return {
      purchaseOrderId: po.id,
      poNumber: po.po_number,
      externalPoNumber: po.external_po_number,
      poDate: po.po_date,
      status: po.status,
      customerId: po.customer_id,
      customerName: custMap.get(po.customer_id) ?? "Unknown Customer",
      currency: po.currency,
      poTotal: moneyStr(po.grand_total),
      invoicedTotal: moneyStr(invoicedTotal),
      paidTotal: moneyStr(paidTotal),
      outstandingTotal: moneyStr(outstandingTotal),
      orderedQty: orderedQty.toFixed(2),
      deliveredQty: deliveredQty.toFixed(2),
      fulfillmentPct,
      counts: {
        hasQuotation: Boolean(po.quotation_id),
        salesOrders: sos.length,
        purchaseRequests: prs.length,
        deliveries: sjs.length,
        basts: basts.length,
        proformas: pfs.length,
        invoices: invs.length,
        taxInvoices: fps.length,
        payments: pays.length,
        receipts: kws.length,
        documents: docs.length,
      },
    };
  });

  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    summaries = summaries.filter(
      (s) =>
        s.poNumber.toLowerCase().includes(q) ||
        (s.externalPoNumber?.toLowerCase().includes(q) ?? false) ||
        s.customerName.toLowerCase().includes(q),
    );
  }

  return summaries;
}

export async function getTransactionWorkspaceDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  poId: string,
): Promise<TransactionWorkspaceDetail> {
  assertWorkspaceAccess(session);
  const companyId = session.company.id;

  const { data: po, error: poError } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("company_id", companyId)
    .eq("id", poId)
    .maybeSingle<RawPoRow>();

  if (poError || !po) {
    throw new NotFoundError("Purchase Order not found.");
  }

  const [
    poItemsRes,
    custRes,
    contactRes,
    qtRes,
    soRes,
    prRes,
    sjRes,
    bastRes,
    drRes,
    pfRes,
    invRes,
    cnRes,
    dnRes,
    fpRes,
    payRes,
    kwRes,
    documents,
  ] = await Promise.all([
    supabase
      .from("purchase_order_items")
      .select("*")
      .eq("purchase_order_id", po.id)
      .order("line_no", { ascending: true })
      .returns<RawPoItemRow[]>(),
    supabase
      .from("customers")
      .select("id, customer_code, company_name, npwp")
      .eq("company_id", companyId)
      .eq("id", po.customer_id)
      .maybeSingle<{
        id: string;
        customer_code: string;
        company_name: string;
        npwp: string | null;
      }>(),
    po.customer_contact_id
      ? supabase
          .from("customer_contacts")
          .select("id, name, email, phone")
          .eq("id", po.customer_contact_id)
          .maybeSingle<{
            id: string;
            name: string;
            email: string | null;
            phone: string | null;
          }>()
      : Promise.resolve({ data: null }),
    po.quotation_id
      ? supabase
          .from("quotations")
          .select("id, quotation_number, quotation_date, status, grand_total")
          .eq("company_id", companyId)
          .eq("id", po.quotation_id)
          .maybeSingle<{
            id: string;
            quotation_number: string;
            quotation_date: string;
            status: string;
            grand_total: string | number;
          }>()
      : Promise.resolve({ data: null }),
    supabase
      .from("sales_orders")
      .select("id, so_number, so_date, status, created_at")
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          so_number: string;
          so_date: string;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("purchase_requests")
      .select("id, pr_number, pr_date, supplier_name, status, created_at")
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          pr_number: string;
          pr_date: string;
          supplier_name: string | null;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("delivery_orders")
      .select(
        "id, sj_number, delivery_date, driver_name, tracking_number, status, created_at",
      )
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          sj_number: string;
          delivery_date: string;
          driver_name: string | null;
          tracking_number: string | null;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("bast")
      .select("id, bast_number, bast_date, receiver_name, status, created_at")
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          bast_number: string;
          bast_date: string;
          receiver_name: string;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("delivery_receipts")
      .select("id, receipt_number, received_date, receiver_name, status, created_at")
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          receipt_number: string;
          received_date: string;
          receiver_name: string;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("proforma_invoices")
      .select("id, proforma_number, issue_date, grand_total, status, created_at")
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          proforma_number: string;
          issue_date: string;
          grand_total: string | number;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("invoices")
      .select(
        "id, invoice_number, invoice_date, due_date, grand_total, status, created_at",
      )
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          invoice_number: string;
          invoice_date: string;
          due_date: string | null;
          grand_total: string | number;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("credit_notes")
      .select(
        "id, credit_note_number, issue_date, grand_total, status, invoice_id, created_at",
      )
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          credit_note_number: string;
          issue_date: string;
          grand_total: string | number;
          status: string;
          invoice_id: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("debit_notes")
      .select(
        "id, debit_note_number, issue_date, grand_total, status, invoice_id, created_at",
      )
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          debit_note_number: string;
          issue_date: string;
          grand_total: string | number;
          status: string;
          invoice_id: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("tax_invoices")
      .select(
        "id, tax_invoice_number, tax_invoice_date, dpp, ppn, invoice_id, status, created_at",
      )
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          tax_invoice_number: string;
          tax_invoice_date: string;
          dpp: string | number;
          ppn: string | number;
          invoice_id: string;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("payments")
      .select(
        "id, payment_number, payment_date, payment_method, reference_number, amount, invoice_id, status, created_at",
      )
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          payment_number: string;
          payment_date: string;
          payment_method: string;
          reference_number: string | null;
          amount: string | number;
          invoice_id: string;
          status: string;
          created_at: string;
        }[]
      >(),
    supabase
      .from("receipts")
      .select("id, receipt_number, receipt_date, amount, payment_id, status, created_at")
      .eq("company_id", companyId)
      .eq("purchase_order_id", po.id)
      .order("created_at", { ascending: false })
      .returns<
        {
          id: string;
          receipt_number: string;
          receipt_date: string;
          amount: string | number;
          payment_id: string;
          status: string;
          created_at: string;
        }[]
      >(),
    listDocumentCenterItems(supabase, session, { purchaseOrderId: po.id }),
  ]);

  const activeDeliveryIds = (sjRes.data ?? [])
    .filter((d) => d.status !== "cancelled")
    .map((d) => d.id);

  const { data: sjItems } =
    activeDeliveryIds.length > 0
      ? await supabase
          .from("delivery_order_items")
          .select("delivery_order_id, purchase_order_item_id, quantity")
          .in("delivery_order_id", activeDeliveryIds)
          .returns<
            {
              delivery_order_id: string;
              purchase_order_item_id: string;
              quantity: string | number;
            }[]
          >()
      : { data: [] };

  const deliveredByPoItem = new Map<string, Decimal>();
  for (const row of sjItems ?? []) {
    const prev = deliveredByPoItem.get(row.purchase_order_item_id) ?? new Decimal(0);
    deliveredByPoItem.set(
      row.purchase_order_item_id,
      prev.plus(toDecimal(row.quantity)),
    );
  }

  let totalOrderedQty = new Decimal(0);
  let totalDeliveredQty = new Decimal(0);

  const items: TransactionWorkspaceItemProgress[] = (poItemsRes.data ?? []).map(
    (item) => {
      const ordered = toDecimal(item.quantity);
      const delivered = deliveredByPoItem.get(item.id) ?? new Decimal(0);
      const remaining = Decimal.max(0, ordered.minus(delivered));
      totalOrderedQty = totalOrderedQty.plus(ordered);
      totalDeliveredQty = totalDeliveredQty.plus(delivered);
      return {
        poItemId: item.id,
        lineNo: item.line_no,
        sku: item.sku_snapshot,
        productName: item.product_name_snapshot,
        unit: item.unit_snapshot,
        orderedQty: ordered.toFixed(2),
        deliveredQty: delivered.toFixed(2),
        remainingQty: remaining.toFixed(2),
        unitPrice: moneyStr(item.unit_price),
        lineTotal: moneyStr(item.line_total),
      };
    },
  );

  const confirmedPays = (payRes.data ?? []).filter((p) => p.status === "confirmed");
  const activeCreditNotes = (cnRes.data ?? []).filter(
    (c) => c.status !== "cancelled",
  );
  const activeDebitNotes = (dnRes.data ?? []).filter(
    (d) => d.status !== "cancelled",
  );
  const activeInvoices = (invRes.data ?? []).filter(
    (i) => i.status !== "cancelled",
  );
  const activeProformas = (pfRes.data ?? []).filter(
    (p) => p.status !== "cancelled",
  );

  const paidByInvoice = new Map<string, Decimal>();
  for (const pay of confirmedPays) {
    const prev = paidByInvoice.get(pay.invoice_id) ?? new Decimal(0);
    paidByInvoice.set(pay.invoice_id, prev.plus(toDecimal(pay.amount)));
  }

  const cnByInvoice = new Map<string, Decimal>();
  for (const cn of activeCreditNotes) {
    const prev = cnByInvoice.get(cn.invoice_id) ?? new Decimal(0);
    cnByInvoice.set(cn.invoice_id, prev.plus(toDecimal(cn.grand_total)));
  }

  const dnByInvoice = new Map<string, Decimal>();
  for (const dn of activeDebitNotes) {
    const prev = dnByInvoice.get(dn.invoice_id) ?? new Decimal(0);
    dnByInvoice.set(dn.invoice_id, prev.plus(toDecimal(dn.grand_total)));
  }

  const invoices = (invRes.data ?? []).map((inv) => {
    const paid = paidByInvoice.get(inv.id) ?? new Decimal(0);
    const cn = cnByInvoice.get(inv.id) ?? new Decimal(0);
    const dn = dnByInvoice.get(inv.id) ?? new Decimal(0);
    const balance =
      inv.status === "cancelled"
        ? new Decimal(0)
        : Decimal.max(
            0,
            toDecimal(inv.grand_total).plus(dn).minus(cn).minus(paid),
          );
    return {
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      invoiceDate: inv.invoice_date,
      dueDate: inv.due_date,
      grandTotal: moneyStr(inv.grand_total),
      paidAmount: moneyStr(paid),
      balanceDue: moneyStr(balance),
      status: inv.status,
      createdAt: inv.created_at,
    };
  });

  const proformaTotal = activeProformas.reduce(
    (acc, p) => acc.plus(toDecimal(p.grand_total)),
    new Decimal(0),
  );
  const invoicedTotal = activeInvoices.reduce(
    (acc, i) => acc.plus(toDecimal(i.grand_total)),
    new Decimal(0),
  );
  const creditNoteTotal = activeCreditNotes.reduce(
    (acc, c) => acc.plus(toDecimal(c.grand_total)),
    new Decimal(0),
  );
  const debitNoteTotal = activeDebitNotes.reduce(
    (acc, d) => acc.plus(toDecimal(d.grand_total)),
    new Decimal(0),
  );
  const paidTotal = confirmedPays.reduce(
    (acc, p) => acc.plus(toDecimal(p.amount)),
    new Decimal(0),
  );
  const outstandingBalance = Decimal.max(
    0,
    invoicedTotal.plus(debitNoteTotal).minus(creditNoteTotal).minus(paidTotal),
  );
  const fulfillmentPct = totalOrderedQty.gt(0)
    ? Math.min(
        100,
        Math.round(totalDeliveredQty.div(totalOrderedQty).mul(100).toNumber()),
      )
    : 0;

  const adjustmentNotes = [
    ...(cnRes.data ?? []).map((c) => ({
      id: c.id,
      noteNumber: c.credit_note_number,
      noteType: "credit_note" as const,
      noteDate: c.issue_date,
      amount: moneyStr(c.grand_total),
      status: c.status,
      invoiceId: c.invoice_id,
      createdAt: c.created_at,
    })),
    ...(dnRes.data ?? []).map((d) => ({
      id: d.id,
      noteNumber: d.debit_note_number,
      noteType: "debit_note" as const,
      noteDate: d.issue_date,
      amount: moneyStr(d.grand_total),
      status: d.status,
      invoiceId: d.invoice_id,
      createdAt: d.created_at,
    })),
  ];

  const salesOrders = (soRes.data ?? []).map((s) => ({
    id: s.id,
    soNumber: s.so_number,
    soDate: s.so_date,
    status: s.status,
    createdAt: s.created_at,
  }));
  const purchaseRequests = (prRes.data ?? []).map((p) => ({
    id: p.id,
    prNumber: p.pr_number,
    prDate: p.pr_date,
    supplierName: p.supplier_name,
    status: p.status,
    createdAt: p.created_at,
  }));
  const deliveries = (sjRes.data ?? []).map((d) => ({
    id: d.id,
    sjNumber: d.sj_number,
    deliveryDate: d.delivery_date,
    driverName: d.driver_name,
    trackingNumber: d.tracking_number,
    status: d.status,
    createdAt: d.created_at,
  }));
  const basts = (bastRes.data ?? []).map((b) => ({
    id: b.id,
    bastNumber: b.bast_number,
    bastDate: b.bast_date,
    receiverName: b.receiver_name,
    status: b.status,
    createdAt: b.created_at,
  }));
  const deliveryReceipts = (drRes.data ?? []).map((r) => ({
    id: r.id,
    receiptNumber: r.receipt_number,
    receivedDate: r.received_date,
    receiverName: r.receiver_name,
    status: r.status,
    createdAt: r.created_at,
  }));
  const proformaInvoices = (pfRes.data ?? []).map((p) => ({
    id: p.id,
    proformaNumber: p.proforma_number,
    issueDate: p.issue_date,
    grandTotal: moneyStr(p.grand_total),
    status: p.status,
    createdAt: p.created_at,
  }));
  const taxInvoices = (fpRes.data ?? []).map((t) => ({
    id: t.id,
    fakturPajakNumber: t.tax_invoice_number,
    fakturPajakDate: t.tax_invoice_date,
    dppAmount: moneyStr(t.dpp),
    ppnAmount: moneyStr(t.ppn),
    invoiceId: t.invoice_id,
    status: t.status,
    createdAt: t.created_at,
  }));
  const payments = (payRes.data ?? []).map((p) => ({
    id: p.id,
    paymentNumber: p.payment_number,
    paymentDate: p.payment_date,
    paymentMethod: p.payment_method,
    referenceNumber: p.reference_number,
    amount: moneyStr(p.amount),
    invoiceId: p.invoice_id,
    status: p.status,
    createdAt: p.created_at,
  }));
  const receipts = (kwRes.data ?? []).map((r) => ({
    id: r.id,
    receiptNumber: r.receipt_number,
    receiptDate: r.receipt_date,
    amount: moneyStr(r.amount),
    paymentId: r.payment_id,
    status: r.status,
    createdAt: r.created_at,
  }));

  const qt = qtRes.data
    ? {
        id: qtRes.data.id,
        quotationNumber: qtRes.data.quotation_number,
        quotationDate: qtRes.data.quotation_date,
        status: qtRes.data.status,
        grandTotal: moneyStr(qtRes.data.grand_total),
      }
    : null;

  const stages: TransactionLifecycleStage[] = [
    {
      key: "quotation",
      label: "Quotation",
      count: qt ? 1 : 0,
      state: qt ? "completed" : "pending",
      primaryHref: qt ? `/quotations/${qt.id}` : undefined,
    },
    {
      key: "po",
      label: "Customer PO",
      count: 1,
      state: po.status === "cancelled" ? "pending" : "completed",
      primaryHref: `/purchase-orders/${po.id}`,
    },
    {
      key: "so",
      label: "Sales Order",
      count: salesOrders.filter((s) => s.status !== "cancelled").length,
      state: salesOrders.some((s) => s.status !== "cancelled")
        ? "completed"
        : "pending",
      primaryHref: salesOrders[0] ? `/sales-orders/${salesOrders[0].id}` : "/sales-orders",
    },
    {
      key: "pr",
      label: "Purchase Request",
      count: purchaseRequests.filter((p) => p.status !== "cancelled").length,
      state: purchaseRequests.some((p) => p.status !== "cancelled")
        ? "completed"
        : "pending",
      primaryHref: purchaseRequests[0]
        ? `/purchase-requests/${purchaseRequests[0].id}`
        : "/sales-orders",
    },
    {
      key: "sj",
      label: "Surat Jalan",
      count: deliveries.filter((d) => d.status !== "cancelled").length,
      state:
        fulfillmentPct >= 100
          ? "completed"
          : deliveries.some((d) => d.status !== "cancelled")
            ? "in_progress"
            : "pending",
      primaryHref: deliveries[0] ? `/deliveries/${deliveries[0].id}` : "/deliveries",
    },
    {
      key: "bast",
      label: "BAST",
      count: basts.filter((b) => b.status !== "cancelled").length,
      state: basts.some((b) => b.status === "completed")
        ? "completed"
        : basts.some((b) => b.status !== "cancelled")
          ? "in_progress"
          : "pending",
      primaryHref: basts[0] ? `/bast/${basts[0].id}` : "/bast",
    },
    {
      key: "proforma",
      label: "Proforma",
      count: proformaInvoices.filter((p) => p.status !== "cancelled").length,
      state: proformaInvoices.some((p) => p.status !== "cancelled")
        ? "completed"
        : "pending",
      primaryHref: proformaInvoices[0]
        ? `/proforma-invoices/${proformaInvoices[0].id}`
        : "/invoices",
    },
    {
      key: "invoice",
      label: "Invoice",
      count: activeInvoices.length,
      state: activeInvoices.length > 0 ? "completed" : "pending",
      primaryHref: invoices[0] ? `/invoices/${invoices[0].id}` : "/invoices",
    },
    {
      key: "faktur_pajak",
      label: "Faktur Pajak",
      count: taxInvoices.filter((t) => t.status !== "cancelled").length,
      state: taxInvoices.some((t) => t.status !== "cancelled")
        ? "completed"
        : "pending",
      primaryHref: "/tax-invoices",
    },
    {
      key: "payment",
      label: "Payment",
      count: confirmedPays.length,
      state:
        activeInvoices.length > 0 && outstandingBalance.lte(0)
          ? "completed"
          : confirmedPays.length > 0
            ? "in_progress"
            : "pending",
      primaryHref: "/payments",
    },
    {
      key: "kwitansi",
      label: "Kwitansi",
      count: receipts.filter((r) => r.status !== "cancelled").length,
      state: receipts.some((r) => r.status !== "cancelled")
        ? "completed"
        : "pending",
      primaryHref: receipts[0]
        ? `/receipts/${receipts[0].id}/print`
        : "/payments",
    },
  ];

  const timeline: TransactionTimelineEvent[] = [
    {
      id: `po-${po.id}`,
      timestamp: po.created_at,
      stage: "Customer PO",
      title: `${po.po_number} created`,
      subtitle: po.external_po_number
        ? `External PO: ${po.external_po_number}`
        : null,
      status: po.status,
      href: `/purchase-orders/${po.id}`,
    },
    ...salesOrders.map((s) => ({
      id: `so-${s.id}`,
      timestamp: s.createdAt,
      stage: "Sales Order",
      title: s.soNumber,
      subtitle: `Date ${s.soDate}`,
      status: s.status,
      href: `/sales-orders/${s.id}`,
    })),
    ...purchaseRequests.map((p) => ({
      id: `pr-${p.id}`,
      timestamp: p.createdAt,
      stage: "Purchase Request",
      title: p.prNumber,
      subtitle: p.supplierName ? `Supplier: ${p.supplierName}` : null,
      status: p.status,
      href: `/purchase-requests/${p.id}`,
    })),
    ...deliveries.map((d) => ({
      id: `sj-${d.id}`,
      timestamp: d.createdAt,
      stage: "Surat Jalan",
      title: d.sjNumber,
      subtitle: d.driverName ? `Driver: ${d.driverName}` : null,
      status: d.status,
      href: `/deliveries/${d.id}`,
    })),
    ...basts.map((b) => ({
      id: `bast-${b.id}`,
      timestamp: b.createdAt,
      stage: "BAST",
      title: b.bastNumber,
      subtitle: `Receiver: ${b.receiverName}`,
      status: b.status,
      href: `/bast/${b.id}`,
    })),
    ...proformaInvoices.map((p) => ({
      id: `pf-${p.id}`,
      timestamp: p.createdAt,
      stage: "Proforma",
      title: p.proformaNumber,
      subtitle: `Issue ${p.issueDate}`,
      status: p.status,
      href: `/proforma-invoices/${p.id}`,
    })),
    ...invoices.map((i) => ({
      id: `inv-${i.id}`,
      timestamp: i.createdAt,
      stage: "Invoice",
      title: i.invoiceNumber,
      subtitle: i.dueDate ? `Due ${i.dueDate}` : `Date ${i.invoiceDate}`,
      status: i.status,
      href: `/invoices/${i.id}`,
    })),
    ...taxInvoices.map((t) => ({
      id: `fp-${t.id}`,
      timestamp: t.createdAt,
      stage: "Faktur Pajak",
      title: t.fakturPajakNumber,
      subtitle: `Date ${t.fakturPajakDate}`,
      status: t.status,
      href: "/tax-invoices",
    })),
    ...payments.map((p) => ({
      id: `pay-${p.id}`,
      timestamp: p.createdAt,
      stage: "Payment",
      title: p.paymentNumber,
      subtitle: p.referenceNumber
        ? `${p.paymentMethod} • ${p.referenceNumber}`
        : p.paymentMethod,
      status: p.status,
      href: "/payments",
    })),
    ...receipts.map((r) => ({
      id: `kw-${r.id}`,
      timestamp: r.createdAt,
      stage: "Kwitansi",
      title: r.receiptNumber,
      subtitle: `Date ${r.receiptDate}`,
      status: r.status,
      href: `/receipts/${r.id}/print`,
    })),
  ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return {
    purchaseOrder: {
      id: po.id,
      poNumber: po.po_number,
      externalPoNumber: po.external_po_number,
      poDate: po.po_date,
      expectedDeliveryDate: po.expected_delivery_date,
      status: po.status,
      currency: po.currency,
      subtotal: moneyStr(po.subtotal),
      discountAmount: moneyStr(po.discount_total),
      taxAmount: moneyStr(po.tax_total),
      grandTotal: moneyStr(po.grand_total),
      notes: po.notes,
      createdAt: po.created_at,
    },
    customer: {
      id: custRes.data?.id ?? po.customer_id,
      code: custRes.data?.customer_code ?? "-",
      companyName: custRes.data?.company_name ?? "Unknown Customer",
      npwp: custRes.data?.npwp ?? null,
      contactName: contactRes.data?.name ?? null,
      contactEmail: contactRes.data?.email ?? null,
      contactPhone: contactRes.data?.phone ?? null,
    },
    quotation: qt,
    salesOrders,
    purchaseRequests,
    deliveries,
    basts,
    deliveryReceipts,
    proformaInvoices,
    invoices,
    adjustmentNotes,
    taxInvoices,
    payments,
    receipts,
    documents,
    items,
    financialSummary: {
      poTotal: moneyStr(po.grand_total),
      proformaTotal: moneyStr(proformaTotal),
      invoicedTotal: moneyStr(invoicedTotal),
      creditNoteTotal: moneyStr(creditNoteTotal),
      debitNoteTotal: moneyStr(debitNoteTotal),
      paidTotal: moneyStr(paidTotal),
      outstandingBalance: moneyStr(outstandingBalance),
      orderedQty: totalOrderedQty.toFixed(2),
      deliveredQty: totalDeliveredQty.toFixed(2),
      fulfillmentPct,
    },
    stages,
    timeline,
  };
}

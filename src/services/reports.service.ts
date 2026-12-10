import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import {
  assertRole,
  assertRoleOrPermission,
  canViewPricing,
} from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import { PermissionDeniedError } from "@/lib/errors/domain-errors";
import type {
  ArAgingRow,
  CustomerRevenueSummary,
  DashboardKpis,
  MonthlyRevenuePoint,
  ReportsWorkspaceData,
  UserSessionContext,
} from "@/types/domain";

function moneyStr(value: Decimal.Value): string {
  return roundMoney(value).toFixed(2);
}

function diffDays(laterIso: string, earlierIso: string): number {
  const later = new Date(`${laterIso.slice(0, 10)}T00:00:00Z`).getTime();
  const earlier = new Date(`${earlierIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.floor((later - earlier) / 86_400_000);
}

export async function getDashboardKpis(
  supabase: SupabaseClient,
  session: UserSessionContext,
  asOfDate = new Date().toISOString().slice(0, 10),
): Promise<DashboardKpis> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const companyId = session.company.id;
  const pricingVisible = canViewPricing(session);

  const [soRes, prRes, sjRes, bastRes, sjItemsRes] = await Promise.all([
    supabase
      .from("sales_orders")
      .select("id, status")
      .eq("company_id", companyId)
      .returns<{ id: string; status: string }[]>(),
    supabase
      .from("purchase_requests")
      .select("id, status")
      .eq("company_id", companyId)
      .returns<{ id: string; status: string }[]>(),
    supabase
      .from("delivery_orders")
      .select("id, status")
      .eq("company_id", companyId)
      .returns<{ id: string; status: string }[]>(),
    supabase
      .from("bast")
      .select("id, status")
      .eq("company_id", companyId)
      .returns<{ id: string; status: string }[]>(),
    supabase
      .from("delivery_order_items")
      .select("delivery_order_id, quantity")
      .returns<{ delivery_order_id: string; quantity: string | number }[]>(),
  ]);

  const activeDeliveryIds = new Set(
    (sjRes.data ?? [])
      .filter((d) => d.status !== "cancelled")
      .map((d) => d.id),
  );
  const deliveredUnits = (sjItemsRes.data ?? []).reduce((acc, item) => {
    if (!activeDeliveryIds.has(item.delivery_order_id)) return acc;
    return acc.plus(toDecimal(item.quantity));
  }, new Decimal(0));

  const operational = {
    activeSalesOrders: (soRes.data ?? []).filter(
      (s) => s.status !== "cancelled" && s.status !== "completed",
    ).length,
    openPurchaseRequests: (prRes.data ?? []).filter(
      (p) => p.status !== "cancelled" && p.status !== "completed",
    ).length,
    deliveriesInTransit: (sjRes.data ?? []).filter(
      (d) => d.status === "issued" || d.status === "in_transit",
    ).length,
    pendingBast: (bastRes.data ?? []).filter(
      (b) => b.status === "draft" || b.status === "issued",
    ).length,
    deliveredUnitsTotal: deliveredUnits.toFixed(2),
  };

  if (!pricingVisible) {
    return {
      role: session.user.role,
      pricingVisible: false,
      operational,
      financial: null,
    };
  }

  const [qtRes, poRes, invRes, cnRes, dnRes, payRes] = await Promise.all([
    supabase
      .from("quotations")
      .select("id, status")
      .eq("company_id", companyId)
      .returns<{ id: string; status: string }[]>(),
    supabase
      .from("purchase_orders")
      .select("id, grand_total, status")
      .eq("company_id", companyId)
      .returns<{ id: string; grand_total: string | number; status: string }[]>(),
    supabase
      .from("invoices")
      .select("id, grand_total, due_date, status")
      .eq("company_id", companyId)
      .returns<
        {
          id: string;
          grand_total: string | number;
          due_date: string | null;
          status: string;
        }[]
      >(),
    supabase
      .from("credit_notes")
      .select("invoice_id, grand_total, status")
      .eq("company_id", companyId)
      .returns<
        { invoice_id: string; grand_total: string | number; status: string }[]
      >(),
    supabase
      .from("debit_notes")
      .select("invoice_id, grand_total, status")
      .eq("company_id", companyId)
      .returns<
        { invoice_id: string; grand_total: string | number; status: string }[]
      >(),
    supabase
      .from("payments")
      .select("invoice_id, amount, status")
      .eq("company_id", companyId)
      .returns<
        { invoice_id: string; amount: string | number; status: string }[]
      >(),
  ]);

  const activePos = (poRes.data ?? []).filter((p) => p.status !== "cancelled");
  const totalPoValue = activePos.reduce(
    (acc, p) => acc.plus(toDecimal(p.grand_total)),
    new Decimal(0),
  );

  const paidByInvoice = new Map<string, Decimal>();
  let totalCollected = new Decimal(0);
  for (const pay of payRes.data ?? []) {
    if (pay.status !== "confirmed") continue;
    const amt = toDecimal(pay.amount);
    totalCollected = totalCollected.plus(amt);
    paidByInvoice.set(
      pay.invoice_id,
      (paidByInvoice.get(pay.invoice_id) ?? new Decimal(0)).plus(amt),
    );
  }

  const cnByInvoice = new Map<string, Decimal>();
  for (const cn of cnRes.data ?? []) {
    if (cn.status === "cancelled") continue;
    cnByInvoice.set(
      cn.invoice_id,
      (cnByInvoice.get(cn.invoice_id) ?? new Decimal(0)).plus(
        toDecimal(cn.grand_total),
      ),
    );
  }

  const dnByInvoice = new Map<string, Decimal>();
  for (const dn of dnRes.data ?? []) {
    if (dn.status === "cancelled") continue;
    dnByInvoice.set(
      dn.invoice_id,
      (dnByInvoice.get(dn.invoice_id) ?? new Decimal(0)).plus(
        toDecimal(dn.grand_total),
      ),
    );
  }

  let totalInvoiced = new Decimal(0);
  let totalOutstandingAr = new Decimal(0);
  let overdueInvoicesCount = 0;
  let overdueArAmount = new Decimal(0);

  for (const inv of invRes.data ?? []) {
    if (inv.status === "cancelled" || inv.status === "draft") continue;
    const invTotal = toDecimal(inv.grand_total)
      .plus(dnByInvoice.get(inv.id) ?? 0)
      .minus(cnByInvoice.get(inv.id) ?? 0);
    totalInvoiced = totalInvoiced.plus(Decimal.max(0, invTotal));

    const balance = Decimal.max(
      0,
      invTotal.minus(paidByInvoice.get(inv.id) ?? 0),
    );
    totalOutstandingAr = totalOutstandingAr.plus(balance);

    if (balance.gt(0) && inv.due_date && diffDays(asOfDate, inv.due_date) > 0) {
      overdueInvoicesCount += 1;
      overdueArAmount = overdueArAmount.plus(balance);
    }
  }

  return {
    role: session.user.role,
    pricingVisible: true,
    operational,
    financial: {
      openQuotationsCount: (qtRes.data ?? []).filter(
        (q) => q.status === "draft" || q.status === "sent",
      ).length,
      activePoCount: activePos.filter((p) => p.status !== "completed").length,
      totalPoValue: moneyStr(totalPoValue),
      totalInvoiced: moneyStr(totalInvoiced),
      totalCollected: moneyStr(totalCollected),
      totalOutstandingAr: moneyStr(totalOutstandingAr),
      overdueInvoicesCount,
      overdueArAmount: moneyStr(overdueArAmount),
    },
  };
}

export async function getFinancialReportsData(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: { asOfDate?: string; dateFrom?: string; dateTo?: string } = {},
): Promise<ReportsWorkspaceData> {
  assertRoleOrPermission(
    session,
    ["admin", "finance"],
    ["report.view_financial"],
  );
  if (!canViewPricing(session)) {
    throw new PermissionDeniedError("Reports require Admin or Finance role.");
  }

  const companyId = session.company.id;
  const asOfDate = options.asOfDate ?? new Date().toISOString().slice(0, 10);

  const [poRes, invRes, cnRes, dnRes, payRes, custRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number, customer_id, po_date, grand_total, status")
      .eq("company_id", companyId)
      .returns<
        {
          id: string;
          po_number: string;
          customer_id: string;
          po_date: string;
          grand_total: string | number;
          status: string;
        }[]
      >(),
    supabase
      .from("invoices")
      .select(
        "id, invoice_number, purchase_order_id, customer_id, invoice_date, due_date, tax_total, grand_total, status",
      )
      .eq("company_id", companyId)
      .returns<
        {
          id: string;
          invoice_number: string;
          purchase_order_id: string;
          customer_id: string;
          invoice_date: string;
          due_date: string | null;
          tax_total: string | number;
          grand_total: string | number;
          status: string;
        }[]
      >(),
    supabase
      .from("credit_notes")
      .select("invoice_id, grand_total, status")
      .eq("company_id", companyId)
      .returns<
        { invoice_id: string; grand_total: string | number; status: string }[]
      >(),
    supabase
      .from("debit_notes")
      .select("invoice_id, grand_total, status")
      .eq("company_id", companyId)
      .returns<
        { invoice_id: string; grand_total: string | number; status: string }[]
      >(),
    supabase
      .from("payments")
      .select("invoice_id, customer_id, payment_date, amount, status")
      .eq("company_id", companyId)
      .returns<
        {
          invoice_id: string;
          customer_id: string;
          payment_date: string;
          amount: string | number;
          status: string;
        }[]
      >(),
    supabase
      .from("customers")
      .select("id, company_name")
      .eq("company_id", companyId)
      .returns<{ id: string; company_name: string }[]>(),
  ]);

  const inDateRange = (dateStr: string) => {
    if (options.dateFrom && dateStr < options.dateFrom) return false;
    if (options.dateTo && dateStr > options.dateTo) return false;
    return true;
  };

  const custMap = new Map(
    (custRes.data ?? []).map((c) => [c.id, c.company_name]),
  );
  const poMap = new Map((poRes.data ?? []).map((p) => [p.id, p]));

  const paidByInvoice = new Map<string, Decimal>();
  const monthlyCollected = new Map<string, Decimal>();
  const collectedByCustomer = new Map<string, Decimal>();
  let totalCollected = new Decimal(0);

  for (const pay of payRes.data ?? []) {
    if (pay.status !== "confirmed" || !inDateRange(pay.payment_date)) continue;
    const amt = toDecimal(pay.amount);
    totalCollected = totalCollected.plus(amt);
    paidByInvoice.set(
      pay.invoice_id,
      (paidByInvoice.get(pay.invoice_id) ?? new Decimal(0)).plus(amt),
    );
    const ym = pay.payment_date.slice(0, 7);
    monthlyCollected.set(
      ym,
      (monthlyCollected.get(ym) ?? new Decimal(0)).plus(amt),
    );
    collectedByCustomer.set(
      pay.customer_id,
      (collectedByCustomer.get(pay.customer_id) ?? new Decimal(0)).plus(amt),
    );
  }

  const cnByInvoice = new Map<string, Decimal>();
  for (const cn of cnRes.data ?? []) {
    if (cn.status === "cancelled") continue;
    cnByInvoice.set(
      cn.invoice_id,
      (cnByInvoice.get(cn.invoice_id) ?? new Decimal(0)).plus(
        toDecimal(cn.grand_total),
      ),
    );
  }

  const dnByInvoice = new Map<string, Decimal>();
  for (const dn of dnRes.data ?? []) {
    if (dn.status === "cancelled") continue;
    dnByInvoice.set(
      dn.invoice_id,
      (dnByInvoice.get(dn.invoice_id) ?? new Decimal(0)).plus(
        toDecimal(dn.grand_total),
      ),
    );
  }

  let totalPoValue = new Decimal(0);
  const monthlyPo = new Map<string, Decimal>();
  const poCountByCustomer = new Map<string, number>();

  for (const po of poRes.data ?? []) {
    if (po.status === "cancelled" || !inDateRange(po.po_date)) continue;
    const amt = toDecimal(po.grand_total);
    totalPoValue = totalPoValue.plus(amt);
    const ym = po.po_date.slice(0, 7);
    monthlyPo.set(ym, (monthlyPo.get(ym) ?? new Decimal(0)).plus(amt));
    poCountByCustomer.set(
      po.customer_id,
      (poCountByCustomer.get(po.customer_id) ?? 0) + 1,
    );
  }

  let totalInvoiced = new Decimal(0);
  let totalOutstandingAr = new Decimal(0);
  let totalPpnInvoiced = new Decimal(0);

  let bucketCurrent = new Decimal(0);
  let bucket1To30 = new Decimal(0);
  let bucket31To60 = new Decimal(0);
  let bucket61To90 = new Decimal(0);
  let bucketOver90 = new Decimal(0);

  const monthlyInvoiced = new Map<string, Decimal>();
  const invoicedByCustomer = new Map<string, Decimal>();
  const arByCustomer = new Map<string, Decimal>();
  const arAgingRows: ArAgingRow[] = [];

  for (const inv of invRes.data ?? []) {
    if (
      inv.status === "cancelled" ||
      inv.status === "draft" ||
      !inDateRange(inv.invoice_date)
    ) {
      continue;
    }

    const netInv = Decimal.max(
      0,
      toDecimal(inv.grand_total)
        .plus(dnByInvoice.get(inv.id) ?? 0)
        .minus(cnByInvoice.get(inv.id) ?? 0),
    );
    const paid = paidByInvoice.get(inv.id) ?? new Decimal(0);
    const balance = Decimal.max(0, netInv.minus(paid));

    totalInvoiced = totalInvoiced.plus(netInv);
    totalPpnInvoiced = totalPpnInvoiced.plus(toDecimal(inv.tax_total));
    totalOutstandingAr = totalOutstandingAr.plus(balance);

    const ym = inv.invoice_date.slice(0, 7);
    monthlyInvoiced.set(
      ym,
      (monthlyInvoiced.get(ym) ?? new Decimal(0)).plus(netInv),
    );
    invoicedByCustomer.set(
      inv.customer_id,
      (invoicedByCustomer.get(inv.customer_id) ?? new Decimal(0)).plus(netInv),
    );
    arByCustomer.set(
      inv.customer_id,
      (arByCustomer.get(inv.customer_id) ?? new Decimal(0)).plus(balance),
    );

    if (balance.gt(0)) {
      const daysPastDue = inv.due_date
        ? Math.max(0, diffDays(asOfDate, inv.due_date))
        : 0;
      let bucket: ArAgingRow["bucket"] = "current";
      if (daysPastDue > 90) {
        bucket = "over_90";
        bucketOver90 = bucketOver90.plus(balance);
      } else if (daysPastDue >= 61) {
        bucket = "61_90";
        bucket61To90 = bucket61To90.plus(balance);
      } else if (daysPastDue >= 31) {
        bucket = "31_60";
        bucket31To60 = bucket31To60.plus(balance);
      } else if (daysPastDue >= 1) {
        bucket = "1_30";
        bucket1To30 = bucket1To30.plus(balance);
      } else {
        bucketCurrent = bucketCurrent.plus(balance);
      }

      arAgingRows.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoice_number,
        purchaseOrderId: inv.purchase_order_id,
        poNumber: poMap.get(inv.purchase_order_id)?.po_number ?? null,
        customerId: inv.customer_id,
        customerName: custMap.get(inv.customer_id) ?? "Unknown Customer",
        invoiceDate: inv.invoice_date,
        dueDate: inv.due_date,
        grandTotal: moneyStr(netInv),
        paidAmount: moneyStr(paid),
        balanceDue: moneyStr(balance),
        daysPastDue,
        bucket,
      });
    }
  }

  arAgingRows.sort((a, b) => b.daysPastDue - a.daysPastDue);

  const allMonths = Array.from(
    new Set([
      ...monthlyPo.keys(),
      ...monthlyInvoiced.keys(),
      ...monthlyCollected.keys(),
    ]),
  ).sort();

  const monthlySeries: MonthlyRevenuePoint[] = allMonths.map((month) => ({
    month,
    poTotal: moneyStr(monthlyPo.get(month) ?? 0),
    invoicedTotal: moneyStr(monthlyInvoiced.get(month) ?? 0),
    collectedTotal: moneyStr(monthlyCollected.get(month) ?? 0),
  }));

  const allCustomerIds = Array.from(
    new Set([
      ...poCountByCustomer.keys(),
      ...invoicedByCustomer.keys(),
      ...collectedByCustomer.keys(),
    ]),
  );

  const topCustomers: CustomerRevenueSummary[] = allCustomerIds
    .map((customerId) => ({
      customerId,
      customerName: custMap.get(customerId) ?? "Unknown Customer",
      poCount: poCountByCustomer.get(customerId) ?? 0,
      invoicedTotal: moneyStr(invoicedByCustomer.get(customerId) ?? 0),
      collectedTotal: moneyStr(collectedByCustomer.get(customerId) ?? 0),
      outstandingAr: moneyStr(arByCustomer.get(customerId) ?? 0),
    }))
    .sort((a, b) =>
      toDecimal(b.invoicedTotal).comparedTo(toDecimal(a.invoicedTotal)),
    )
    .slice(0, 15);

  const collectionRatePct = totalInvoiced.gt(0)
    ? Math.min(
        100,
        Math.round(totalCollected.div(totalInvoiced).mul(100).toNumber()),
      )
    : 0;

  return {
    asOfDate,
    currency: session.company.defaultCurrency,
    summary: {
      totalPoValue: moneyStr(totalPoValue),
      totalInvoiced: moneyStr(totalInvoiced),
      totalCollected: moneyStr(totalCollected),
      totalOutstandingAr: moneyStr(totalOutstandingAr),
      totalPpnInvoiced: moneyStr(totalPpnInvoiced),
      collectionRatePct,
    },
    agingBuckets: {
      current: moneyStr(bucketCurrent),
      days1To30: moneyStr(bucket1To30),
      days31To60: moneyStr(bucket31To60),
      days61To90: moneyStr(bucket61To90),
      over90: moneyStr(bucketOver90),
    },
    arAgingRows,
    monthlySeries,
    topCustomers,
  };
}

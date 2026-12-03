"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import Decimal from "decimal.js";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatCurrency, toDecimal } from "@/lib/decimal/money";
import type { TransactionWorkspaceSummary } from "@/types/domain";

interface TransactionsIndexProps {
  summaries: TransactionWorkspaceSummary[];
}

function statusVariant(status: string) {
  switch (status) {
    case "completed":
    case "paid":
      return "success" as const;
    case "cancelled":
      return "destructive" as const;
    case "processing":
    case "partial":
    case "confirmed":
      return "info" as const;
    default:
      return "default" as const;
  }
}

export function TransactionsIndex({ summaries }: TransactionsIndexProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summaries.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.poNumber.toLowerCase().includes(q) ||
        (row.externalPoNumber?.toLowerCase().includes(q) ?? false) ||
        row.customerName.toLowerCase().includes(q)
      );
    });
  }, [summaries, search, statusFilter]);

  const kpis = useMemo(() => {
    const poTotal = filtered.reduce(
      (acc, r) => acc.plus(toDecimal(r.poTotal)),
      new Decimal(0),
    );
    const invoicedTotal = filtered.reduce(
      (acc, r) => acc.plus(toDecimal(r.invoicedTotal)),
      new Decimal(0),
    );
    const paidTotal = filtered.reduce(
      (acc, r) => acc.plus(toDecimal(r.paidTotal)),
      new Decimal(0),
    );
    const outstandingTotal = filtered.reduce(
      (acc, r) => acc.plus(toDecimal(r.outstandingTotal)),
      new Decimal(0),
    );
    return {
      count: filtered.length,
      poTotal: formatCurrency(poTotal),
      invoicedTotal: formatCurrency(invoicedTotal),
      paidTotal: formatCurrency(paidTotal),
      outstandingTotal: formatCurrency(outstandingTotal),
    };
  }, [filtered]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Transaction Workspace
          </h1>
          <p className="text-xs text-slate-500">
            Unified end-to-end lifecycle tracking from Quotation and Customer PO
            through Delivery, BAST, Invoice, Faktur Pajak, Payment, and Kwitansi.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Transactions
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">{kpis.count}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Total PO Value
          </p>
          <p className="mt-1 text-lg font-bold text-slate-900">{kpis.poTotal}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Total Invoiced
          </p>
          <p className="mt-1 text-lg font-bold text-blue-700">
            {kpis.invoicedTotal}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Total Paid
          </p>
          <p className="mt-1 text-lg font-bold text-emerald-700">
            {kpis.paidTotal}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Outstanding
          </p>
          <p className="mt-1 text-lg font-bold text-amber-700">
            {kpis.outstandingTotal}
          </p>
        </Card>
      </div>

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by PO number, Customer PO, or Customer name..."
              className="pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="confirmed">Confirmed</option>
            <option value="processing">Processing</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No transactions match your current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="pb-2.5 pr-3 font-semibold">PO & Customer</th>
                  <th className="pb-2.5 pr-3 font-semibold">Fulfillment</th>
                  <th className="pb-2.5 pr-3 font-semibold">Lifecycle Docs</th>
                  <th className="pb-2.5 pr-3 text-right font-semibold">
                    PO / Invoiced / Paid
                  </th>
                  <th className="pb-2.5 pr-3 text-right font-semibold">
                    Outstanding
                  </th>
                  <th className="pb-2.5 text-right font-semibold">Workspace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => (
                  <tr key={row.purchaseOrderId} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3 align-top">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/transactions/${row.purchaseOrderId}` as "/dashboard"}
                          className="font-semibold text-blue-700 hover:underline"
                        >
                          {row.poNumber}
                        </Link>
                        <Badge variant={statusVariant(row.status)}>
                          {row.status}
                        </Badge>
                      </div>
                      <p className="mt-0.5 font-medium text-slate-800">
                        {row.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {row.poDate}
                        {row.externalPoNumber
                          ? ` • Cust PO: ${row.externalPoNumber}`
                          : ""}
                      </p>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <div className="w-32">
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-slate-600">Delivered</span>
                          <span className="font-semibold text-slate-900">
                            {row.fulfillmentPct}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full rounded-full bg-blue-600"
                            style={{ width: `${row.fulfillmentPct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <div className="flex flex-wrap gap-1">
                        {row.counts.hasQuotation ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                            QT
                          </span>
                        ) : null}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          SO {row.counts.salesOrders}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          SJ {row.counts.deliveries}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          BAST {row.counts.basts}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          INV {row.counts.invoices}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          FP {row.counts.taxInvoices}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          PAY {row.counts.payments}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          KW {row.counts.receipts}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-right align-top">
                      <p className="font-semibold text-slate-900">
                        {formatCurrency(row.poTotal, row.currency)}
                      </p>
                      <p className="text-[11px] text-blue-700">
                        Inv: {formatCurrency(row.invoicedTotal, row.currency)}
                      </p>
                      <p className="text-[11px] text-emerald-700">
                        Paid: {formatCurrency(row.paidTotal, row.currency)}
                      </p>
                    </td>
                    <td className="py-3 pr-3 text-right align-top font-semibold text-amber-700">
                      {formatCurrency(row.outstandingTotal, row.currency)}
                    </td>
                    <td className="py-3 text-right align-top">
                      <Link
                        href={`/transactions/${row.purchaseOrderId}` as "/dashboard"}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

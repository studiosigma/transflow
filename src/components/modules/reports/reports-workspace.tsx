"use client";

import Link from "next/link";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/decimal/money";
import type { ReportsWorkspaceData } from "@/types/domain";

interface ReportsWorkspaceProps {
  data: ReportsWorkspaceData;
  dateFrom?: string;
  dateTo?: string;
}

const BUCKET_LABEL: Record<string, string> = {
  current: "Current",
  "1_30": "1-30 Days",
  "31_60": "31-60 Days",
  "61_90": "61-90 Days",
  over_90: "> 90 Days",
};

function csvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

function downloadCsv(filename: string, header: string[], rows: string[][]) {
  const csvContent =
    "\uFEFF" +
    [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join(
      "\n",
    );
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ReportsWorkspace({
  data,
  dateFrom,
  dateTo,
}: ReportsWorkspaceProps) {
  function exportArAgingCsv() {
    downloadCsv(
      `ar-aging-${data.asOfDate}.csv`,
      [
        "Invoice Number",
        "PO Number",
        "Customer",
        "Invoice Date",
        "Due Date",
        "Grand Total",
        "Paid Amount",
        "Balance Due",
        "Days Past Due",
        "Bucket",
      ],
      data.arAgingRows.map((r) => [
        r.invoiceNumber,
        r.poNumber ?? "",
        r.customerName,
        r.invoiceDate,
        r.dueDate ?? "",
        r.grandTotal,
        r.paidAmount,
        r.balanceDue,
        String(r.daysPastDue),
        BUCKET_LABEL[r.bucket] ?? r.bucket,
      ]),
    );
  }

  function exportMonthlyCsv() {
    downloadCsv(
      `monthly-revenue-${data.asOfDate}.csv`,
      ["Month", "PO Value", "Invoiced", "Collected"],
      data.monthlySeries.map((m) => [
        m.month,
        m.poTotal,
        m.invoicedTotal,
        m.collectedTotal,
      ]),
    );
  }

  function exportTopCustomersCsv() {
    downloadCsv(
      `top-customers-${data.asOfDate}.csv`,
      ["Customer", "PO Count", "Invoiced", "Outstanding AR"],
      data.topCustomers.map((c) => [
        c.customerName,
        String(c.poCount),
        c.invoicedTotal,
        c.outstandingAr,
      ]),
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Financial Reports &amp; AR Aging
          </h1>
          <p className="text-xs text-slate-500">
            As of {data.asOfDate} • Revenue, collections, PPN tax summary, and
            accounts receivable aging.
          </p>
        </div>

        <form method="GET" className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            name="dateFrom"
            defaultValue={dateFrom ?? ""}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            name="dateTo"
            defaultValue={dateTo ?? ""}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          />
          <Button type="submit" variant="outline" size="sm">
            Apply
          </Button>
          {dateFrom || dateTo ? (
            <Link
              href={"/reports" as "/dashboard"}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Reset
            </Link>
          ) : null}
        </form>
      </div>

      {/* Summary KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            PO Value
          </p>
          <p className="mt-1 text-base font-bold text-slate-900">
            {formatCurrency(data.summary.totalPoValue, data.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Net Invoiced
          </p>
          <p className="mt-1 text-base font-bold text-blue-700">
            {formatCurrency(data.summary.totalInvoiced, data.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Collected
          </p>
          <p className="mt-1 text-base font-bold text-emerald-700">
            {formatCurrency(data.summary.totalCollected, data.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Outstanding AR
          </p>
          <p className="mt-1 text-base font-bold text-amber-700">
            {formatCurrency(data.summary.totalOutstandingAr, data.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            PPN Invoiced
          </p>
          <p className="mt-1 text-base font-bold text-slate-900">
            {formatCurrency(data.summary.totalPpnInvoiced, data.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Collection Rate
          </p>
          <p className="mt-1 text-base font-bold text-slate-900">
            {data.summary.collectionRatePct}%
          </p>
        </Card>
      </div>

      {/* AR Aging Buckets */}
      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">
          AR Aging Summary
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">Current</p>
            <p className="mt-1 text-sm font-bold text-slate-900">
              {formatCurrency(data.agingBuckets.current, data.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
            <p className="text-[11px] font-medium text-blue-700">1–30 Days</p>
            <p className="mt-1 text-sm font-bold text-blue-900">
              {formatCurrency(data.agingBuckets.days1To30, data.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
            <p className="text-[11px] font-medium text-amber-700">31–60 Days</p>
            <p className="mt-1 text-sm font-bold text-amber-900">
              {formatCurrency(data.agingBuckets.days31To60, data.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3">
            <p className="text-[11px] font-medium text-orange-700">61–90 Days</p>
            <p className="mt-1 text-sm font-bold text-orange-900">
              {formatCurrency(data.agingBuckets.days61To90, data.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3">
            <p className="text-[11px] font-medium text-rose-700">&gt; 90 Days</p>
            <p className="mt-1 text-sm font-bold text-rose-900">
              {formatCurrency(data.agingBuckets.over90, data.currency)}
            </p>
          </div>
        </div>
      </Card>

      {/* AR Aging Detail Table */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Open Invoices — AR Aging ({data.arAgingRows.length})
          </h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportArAgingCsv}
            disabled={data.arAgingRows.length === 0}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>

        {data.arAgingRows.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No outstanding receivables for the selected range.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="pb-2 pr-3">Invoice</th>
                  <th className="pb-2 pr-3">Customer</th>
                  <th className="pb-2 pr-3">Due Date</th>
                  <th className="pb-2 pr-3 text-right">Net Total</th>
                  <th className="pb-2 pr-3 text-right">Paid</th>
                  <th className="pb-2 pr-3 text-right">Balance Due</th>
                  <th className="pb-2 text-right">Aging</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.arAgingRows.map((row) => (
                  <tr key={row.invoiceId} className="hover:bg-slate-50/60">
                    <td className="py-2.5 pr-3">
                      <Link
                        href={`/invoices/${row.invoiceId}` as "/dashboard"}
                        className="font-semibold text-blue-700 hover:underline"
                      >
                        {row.invoiceNumber}
                      </Link>
                      {row.poNumber ? (
                        <p className="text-[11px] text-slate-500">
                          {row.poNumber}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-800">
                      {row.customerName}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {row.dueDate ?? "-"}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {formatCurrency(row.grandTotal, data.currency)}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-emerald-700">
                      {formatCurrency(row.paidAmount, data.currency)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-amber-700">
                      {formatCurrency(row.balanceDue, data.currency)}
                    </td>
                    <td className="py-2.5 text-right">
                      <Badge
                        variant={
                          row.bucket === "over_90" || row.bucket === "61_90"
                            ? "destructive"
                            : row.bucket === "current"
                              ? "success"
                              : "warning"
                        }
                      >
                        {row.daysPastDue > 0
                          ? `${row.daysPastDue}d`
                          : "Current"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Monthly Series & Top Customers */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Monthly PO, Invoiced &amp; Collected
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportMonthlyCsv}
              disabled={data.monthlySeries.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
          {data.monthlySeries.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No monthly data yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                    <th className="pb-2 pr-3">Month</th>
                    <th className="pb-2 pr-3 text-right">PO Value</th>
                    <th className="pb-2 pr-3 text-right">Invoiced</th>
                    <th className="pb-2 text-right">Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.monthlySeries.map((m) => (
                    <tr key={m.month}>
                      <td className="py-2 pr-3 font-semibold text-slate-800">
                        {m.month}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        {formatCurrency(m.poTotal, data.currency)}
                      </td>
                      <td className="py-2 pr-3 text-right text-blue-700">
                        {formatCurrency(m.invoicedTotal, data.currency)}
                      </td>
                      <td className="py-2 text-right text-emerald-700">
                        {formatCurrency(m.collectedTotal, data.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Top Customers by Invoiced Revenue
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportTopCustomersCsv}
              disabled={data.topCustomers.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
          {data.topCustomers.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No customer revenue yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                    <th className="pb-2 pr-3">Customer</th>
                    <th className="pb-2 pr-3 text-right">POs</th>
                    <th className="pb-2 pr-3 text-right">Invoiced</th>
                    <th className="pb-2 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.topCustomers.map((c) => (
                    <tr key={c.customerId}>
                      <td className="py-2 pr-3 font-medium text-slate-800">
                        <Link
                          href={`/customers/${c.customerId}` as "/dashboard"}
                          className="hover:text-blue-700 hover:underline"
                        >
                          {c.customerName}
                        </Link>
                      </td>
                      <td className="py-2 pr-3 text-right">{c.poCount}</td>
                      <td className="py-2 pr-3 text-right text-blue-700">
                        {formatCurrency(c.invoicedTotal, data.currency)}
                      </td>
                      <td className="py-2 text-right font-semibold text-amber-700">
                        {formatCurrency(c.outstandingAr, data.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

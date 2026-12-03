"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Printer,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/decimal/money";
import type { TransactionWorkspaceDetail } from "@/types/domain";

interface TransactionWorkspaceViewProps {
  detail: TransactionWorkspaceDetail;
}

type WorkspaceTab = "overview" | "billing" | "documents";

export function TransactionWorkspaceView({
  detail,
}: TransactionWorkspaceViewProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const { purchaseOrder: po, customer, financialSummary: fin } = detail;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Link
              href={"/transactions" as "/dashboard"}
              className="inline-flex items-center gap-1 hover:text-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Transaction Workspace
            </Link>
            <span>/</span>
            <span className="font-medium text-slate-700">{po.poNumber}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900">{po.poNumber}</h1>
            <Badge
              variant={
                po.status === "completed"
                  ? "success"
                  : po.status === "cancelled"
                    ? "destructive"
                    : "info"
              }
            >
              {po.status}
            </Badge>
            {po.externalPoNumber ? (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                Customer PO: {po.externalPoNumber}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-slate-600">
            <Link
              href={`/customers/${customer.id}` as "/dashboard"}
              className="font-semibold text-blue-700 hover:underline"
            >
              {customer.companyName}
            </Link>
            {customer.contactName ? ` • PIC: ${customer.contactName}` : ""}
            {customer.npwp ? ` • NPWP: ${customer.npwp}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/purchase-orders/${po.id}` as "/dashboard"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            PO Detail
          </Link>
          <Link
            href={"/documents" as "/dashboard"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-3.5 w-3.5" />
            Document Center ({detail.documents.length})
          </Link>
        </div>
      </div>

      {/* 11-Stage Lifecycle Pipeline */}
      <Card className="p-4">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          End-to-End Transaction Lifecycle
        </p>
        <div className="grid gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-11">
          {detail.stages.map((stage) => {
            const stateClasses =
              stage.state === "completed"
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                : stage.state === "in_progress"
                  ? "border-blue-200 bg-blue-50/70 text-blue-900"
                  : "border-slate-200 bg-slate-50 text-slate-500";
            const content = (
              <div
                className={`flex h-full flex-col justify-between rounded-lg border p-2.5 transition hover:shadow-xs ${stateClasses}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold leading-tight">
                    {stage.label}
                  </span>
                  {stage.state === "completed" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <Clock className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  )}
                </div>
                <p className="mt-2 text-xs font-bold">{stage.count}</p>
              </div>
            );

            return stage.primaryHref ? (
              <Link key={stage.key} href={stage.primaryHref as "/dashboard"}>
                {content}
              </Link>
            ) : (
              <div key={stage.key}>{content}</div>
            );
          })}
        </div>
      </Card>

      {/* Financial & Fulfillment KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            PO Grand Total
          </p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatCurrency(fin.poTotal, po.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Invoiced Total
          </p>
          <p className="mt-1 text-lg font-bold text-blue-700">
            {formatCurrency(fin.invoicedTotal, po.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Confirmed Paid
          </p>
          <p className="mt-1 text-lg font-bold text-emerald-700">
            {formatCurrency(fin.paidTotal, po.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Outstanding Balance
          </p>
          <p className="mt-1 text-lg font-bold text-amber-700">
            {formatCurrency(fin.outstandingBalance, po.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Fulfillment
            </p>
            <span className="text-xs font-bold text-slate-900">
              {fin.fulfillmentPct}%
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-blue-600"
              style={{ width: `${fin.fulfillmentPct}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            {fin.deliveredQty} / {fin.orderedQty} units
          </p>
        </Card>
      </div>

      {/* Workspace Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            ["overview", "Overview & Fulfillment"],
            ["billing", "Billing, Tax & Payments"],
            ["documents", "Documents & Timeline"],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setActiveTab(tabKey)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === tabKey
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === "overview" ? (
        <div className="space-y-6">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              Item Fulfillment Progress
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                    <th className="pb-2 pr-3">#</th>
                    <th className="pb-2 pr-3">Product / SKU</th>
                    <th className="pb-2 pr-3 text-right">Ordered</th>
                    <th className="pb-2 pr-3 text-right">Delivered</th>
                    <th className="pb-2 pr-3 text-right">Remaining</th>
                    <th className="pb-2 pr-3 text-right">Unit Price</th>
                    <th className="pb-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.items.map((item) => (
                    <tr key={item.poItemId}>
                      <td className="py-2.5 pr-3 text-slate-500">{item.lineNo}</td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-slate-900">
                          {item.productName}
                        </p>
                        {item.sku ? (
                          <p className="text-[11px] text-slate-500">
                            SKU: {item.sku}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3 text-right">
                        {item.orderedQty} {item.unit}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-medium text-emerald-700">
                        {item.deliveredQty} {item.unit}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-medium text-amber-700">
                        {item.remainingQty} {item.unit}
                      </td>
                      <td className="py-2.5 pr-3 text-right">
                        {formatCurrency(item.unitPrice, po.currency)}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-slate-900">
                        {formatCurrency(item.lineTotal, po.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-4">
              <h3 className="mb-2.5 text-sm font-semibold text-slate-900">
                Sales Orders & Purchase Requests
              </h3>
              <div className="space-y-2 text-xs">
                {detail.salesOrders.map((so) => (
                  <Link
                    key={so.id}
                    href={`/sales-orders/${so.id}` as "/dashboard"}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
                  >
                    <div>
                      <p className="font-semibold text-blue-700">{so.soNumber}</p>
                      <p className="text-[11px] text-slate-500">SO • {so.soDate}</p>
                    </div>
                    <Badge>{so.status}</Badge>
                  </Link>
                ))}
                {detail.purchaseRequests.map((pr) => (
                  <Link
                    key={pr.id}
                    href={`/purchase-requests/${pr.id}` as "/dashboard"}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
                  >
                    <div>
                      <p className="font-semibold text-blue-700">{pr.prNumber}</p>
                      <p className="text-[11px] text-slate-500">
                        PR • {pr.supplierName ?? pr.prDate}
                      </p>
                    </div>
                    <Badge>{pr.status}</Badge>
                  </Link>
                ))}
                {detail.salesOrders.length === 0 &&
                detail.purchaseRequests.length === 0 ? (
                  <p className="text-slate-500">No SO or PR linked yet.</p>
                ) : null}
              </div>
            </Card>

            <Card className="p-4">
              <h3 className="mb-2.5 text-sm font-semibold text-slate-900">
                Deliveries (Surat Jalan) & BAST
              </h3>
              <div className="space-y-2 text-xs">
                {detail.deliveries.map((sj) => (
                  <Link
                    key={sj.id}
                    href={`/deliveries/${sj.id}` as "/dashboard"}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
                  >
                    <div>
                      <p className="font-semibold text-blue-700">{sj.sjNumber}</p>
                      <p className="text-[11px] text-slate-500">
                        SJ • {sj.deliveryDate}
                        {sj.driverName ? ` • ${sj.driverName}` : ""}
                      </p>
                    </div>
                    <Badge>{sj.status}</Badge>
                  </Link>
                ))}
                {detail.basts.map((b) => (
                  <Link
                    key={b.id}
                    href={`/bast/${b.id}` as "/dashboard"}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
                  >
                    <div>
                      <p className="font-semibold text-blue-700">{b.bastNumber}</p>
                      <p className="text-[11px] text-slate-500">
                        BAST • Receiver: {b.receiverName}
                      </p>
                    </div>
                    <Badge>{b.status}</Badge>
                  </Link>
                ))}
                {detail.deliveries.length === 0 && detail.basts.length === 0 ? (
                  <p className="text-slate-500">No deliveries or BAST yet.</p>
                ) : null}
              </div>
            </Card>
          </div>
        </div>
      ) : activeTab === "billing" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-900">
              Invoices, Proforma & Adjustments
            </h3>
            <div className="space-y-2 text-xs">
              {detail.proformaInvoices.map((pf) => (
                <Link
                  key={pf.id}
                  href={`/proforma-invoices/${pf.id}` as "/dashboard"}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
                >
                  <div>
                    <p className="font-semibold text-blue-700">
                      {pf.proformaNumber}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Proforma • {pf.issueDate}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">
                      {formatCurrency(pf.grandTotal, po.currency)}
                    </p>
                    <Badge>{pf.status}</Badge>
                  </div>
                </Link>
              ))}
              {detail.invoices.map((inv) => (
                <Link
                  key={inv.id}
                  href={`/invoices/${inv.id}` as "/dashboard"}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
                >
                  <div>
                    <p className="font-semibold text-blue-700">
                      {inv.invoiceNumber}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Paid: {formatCurrency(inv.paidAmount, po.currency)} • Bal:{" "}
                      {formatCurrency(inv.balanceDue, po.currency)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">
                      {formatCurrency(inv.grandTotal, po.currency)}
                    </p>
                    <Badge>{inv.status}</Badge>
                  </div>
                </Link>
              ))}
              {detail.adjustmentNotes.map((note) => (
                <div
                  key={note.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {note.noteNumber}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {note.noteType === "credit_note"
                        ? "Credit Note"
                        : "Debit Note"}{" "}
                      • {note.noteDate}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">
                      {formatCurrency(note.amount, po.currency)}
                    </p>
                    <Badge>{note.status}</Badge>
                  </div>
                </div>
              ))}
              {detail.invoices.length === 0 &&
              detail.proformaInvoices.length === 0 ? (
                <p className="text-slate-500">No invoices or proformas yet.</p>
              ) : null}
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-900">
              Faktur Pajak, Payments & Kwitansi
            </h3>
            <div className="space-y-2 text-xs">
              {detail.taxInvoices.map((fp) => (
                <div
                  key={fp.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {fp.fakturPajakNumber}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Faktur Pajak • PPN:{" "}
                      {formatCurrency(fp.ppnAmount, po.currency)}
                    </p>
                  </div>
                  <Badge>{fp.status}</Badge>
                </div>
              ))}
              {detail.payments.map((pay) => (
                <div
                  key={pay.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {pay.paymentNumber}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {pay.paymentDate} • {pay.paymentMethod}
                      {pay.referenceNumber ? ` • ${pay.referenceNumber}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-emerald-700">
                      {formatCurrency(pay.amount, po.currency)}
                    </p>
                    <Badge>{pay.status}</Badge>
                  </div>
                </div>
              ))}
              {detail.receipts.map((kw) => (
                <Link
                  key={kw.id}
                  href={`/receipts/${kw.id}/print` as "/dashboard"}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"
                >
                  <div>
                    <p className="font-semibold text-blue-700">
                      {kw.receiptNumber}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Kwitansi • {kw.receiptDate}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Printer className="h-3.5 w-3.5 text-slate-400" />
                    <Badge>{kw.status}</Badge>
                  </div>
                </Link>
              ))}
              {detail.taxInvoices.length === 0 &&
              detail.payments.length === 0 &&
              detail.receipts.length === 0 ? (
                <p className="text-slate-500">
                  No tax invoices, payments, or receipts recorded yet.
                </p>
              ) : null}
            </div>
          </Card>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-900">
              Linked Documents ({detail.documents.length})
            </h3>
            {detail.documents.length === 0 ? (
              <p className="text-xs text-slate-500">
                No files uploaded for this PO yet.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {detail.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">
                        {doc.fileName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {doc.documentType} • {doc.uploadedAt.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <a
                        href={`/api/documents/${doc.id}/download?mode=preview`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Preview
                      </a>
                      <a
                        href={`/api/documents/${doc.id}/download`}
                        className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                        aria-label={`Download ${doc.fileName}`}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-900">
              Transaction Timeline
            </h3>
            <div className="space-y-2.5 text-xs">
              {detail.timeline.map((event) => (
                <div
                  key={event.id}
                  className="flex items-start justify-between gap-2 border-l-2 border-slate-200 pl-3"
                >
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-slate-500">
                      {event.stage}
                    </p>
                    {event.href ? (
                      <Link
                        href={event.href as "/dashboard"}
                        className="font-semibold text-blue-700 hover:underline"
                      >
                        {event.title}
                      </Link>
                    ) : (
                      <p className="font-semibold text-slate-900">
                        {event.title}
                      </p>
                    )}
                    {event.subtitle ? (
                      <p className="text-[11px] text-slate-500">
                        {event.subtitle}
                      </p>
                    ) : null}
                  </div>
                  <Badge>{event.status}</Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

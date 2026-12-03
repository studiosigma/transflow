"use client";

import {
  ArrowLeft,
  ArrowRightCircle,
  CheckCircle2,
  Printer,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  convertProformaToInvoiceAction,
  transitionProformaStatusAction,
} from "@/actions/invoice.actions";
import { proformaStatusBadgeVariant } from "@/components/modules/invoices/invoices-workspace";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/errors/action-result";
import type { ProformaDetailData } from "@/types/domain";

export function ProformaDetailView({
  detail,
  canManage,
  canCancelFinal,
  canOverrideQty,
}: {
  detail: ProformaDetailData;
  canManage: boolean;
  canCancelFinal: boolean;
  canOverrideQty: boolean;
}) {
  const router = useRouter();
  const { proforma, items } = detail;

  const [convertOpen, setConvertOpen] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [isOverride, setIsOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  function runStatus(nextStatus: "issued" | "cancelled", reason?: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionProformaStatusAction({
        proformaId: proforma.id,
        nextStatus,
        reason,
      });
      setFeedback(res);
      if (res.ok) {
        setCancelOpen(false);
        router.refresh();
      }
    });
  }

  function handleConvert(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await convertProformaToInvoiceAction({
        proformaId: proforma.id,
        invoiceDate,
        initialStatus: "draft",
        isOverride,
        overrideReason: isOverride ? overrideReason : null,
      });
      setFeedback(res);
      if (res.ok && res.data?.id) {
        router.push(`/invoices/${res.data.id}` as "/invoices");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <Link
            href="/invoices"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Invoices &amp; Proforma
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {proforma.proformaNumber}
            </h1>
            <Badge variant={proformaStatusBadgeVariant(proforma.status)}>
              {proforma.status}
            </Badge>
          </div>

          <p className="text-xs text-slate-500">
            {proforma.customerName} ({proforma.customerCode}) &middot; PO{" "}
            <Link
              href={`/purchase-orders/${proforma.purchaseOrderId}`}
              className="font-mono text-blue-600 hover:underline"
            >
              {proforma.poNumber}
            </Link>
            {proforma.convertedInvoiceId && proforma.convertedInvoiceNumber ? (
              <>
                {" "}
                &middot; Converted to{" "}
                <Link
                  href={`/invoices/${proforma.convertedInvoiceId}` as "/invoices"}
                  className="font-mono text-blue-600 hover:underline"
                >
                  {proforma.convertedInvoiceNumber}
                </Link>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/proforma-invoices/${proforma.id}/print` as "/invoices"}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Proforma
          </Link>

          {canManage && proforma.status === "draft" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("issued")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Issue Proforma
            </Button>
          ) : null}

          {canManage && proforma.status === "issued" ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setConvertOpen((v) => !v)}
            >
              <ArrowRightCircle className="h-4 w-4" />
              Convert to Invoice
            </Button>
          ) : null}

          {proforma.status !== "converted" &&
          proforma.status !== "cancelled" &&
          (proforma.status === "draft" ? canManage : canCancelFinal) ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => setCancelOpen((v) => !v)}
            >
              <XCircle className="h-4 w-4" />
              Cancel Proforma
            </Button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {convertOpen && proforma.status === "issued" ? (
        <Card className="border-blue-200">
          <CardHeader>
            <CardTitle className="text-sm">
              Convert Proforma to Official Draft Invoice
            </CardTitle>
            <CardDescription>
              Delivery-before-invoice validation runs during conversion.
              Authorized Finance/Admin users may enable Override if converting
              before physical shipment.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleConvert} className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Invoice Date *</Label>
                  <Input
                    type="date"
                    required
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                  />
                </div>
                {canOverrideQty ? (
                  <div className="flex items-end pb-1.5">
                    <label className="flex items-center gap-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={isOverride}
                        onChange={(e) => setIsOverride(e.target.checked)}
                      />
                      Allow Pre-Delivery Override (`invoice.override_qty`)
                    </label>
                  </div>
                ) : null}
              </div>

              {isOverride ? (
                <div className="space-y-1">
                  <Label>Override Reason *</Label>
                  <Input
                    required
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Reason for pre-delivery billing (min 5 chars)"
                  />
                </div>
              ) : null}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConvertOpen(false)}
                >
                  Close
                </Button>
                <Button type="submit" disabled={isPending}>
                  Create Official Draft Invoice
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {cancelOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Cancel Proforma Invoice</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Cancellation reason (min 5 chars)"
            />
            <Button
              type="button"
              variant="destructive"
              disabled={isPending || cancelReason.trim().length < 5}
              onClick={() => runStatus("cancelled", cancelReason)}
            >
              Confirm Cancel
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Customer</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">
              {proforma.customerName}
            </p>
            <p>{detail.customerAddress ?? "—"}</p>
            {detail.customerNpwp ? <p>NPWP: {detail.customerNpwp}</p> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Schedule &amp; Terms</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">Issue Date:</span>{" "}
              {proforma.issueDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Due Date:</span>{" "}
              {proforma.dueDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Terms:</span>{" "}
              {proforma.paymentTermsLabel}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Proforma Totals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>DPP (Tax Base)</span>
              <MoneyDisplay
                amount={proforma.taxBase}
                currency={proforma.currency}
              />
            </div>
            <div className="flex justify-between">
              <span>PPN (Tax Total)</span>
              <MoneyDisplay
                amount={proforma.taxTotal}
                currency={proforma.currency}
              />
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1 text-sm font-bold text-slate-900">
              <span>Grand Total</span>
              <MoneyDisplay
                amount={proforma.grandTotal}
                currency={proforma.currency}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Proforma Items ({items.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">SKU &amp; Item</th>
                <th className="py-2 pr-3 text-right">Qty</th>
                <th className="py-2 pr-3 text-right">Unit Price</th>
                <th className="py-2 pr-3 text-right">Tax</th>
                <th className="py-2 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 pr-3 text-slate-400">{item.lineNo}</td>
                  <td className="py-2.5 pr-3">
                    <p className="font-medium text-slate-900">
                      {item.productNameSnapshot}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {item.skuSnapshot}
                    </p>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {Number(item.quantity)} {item.unitSnapshot}
                  </td>
                  <td className="py-2.5 pr-3 text-right">
                    <MoneyDisplay
                      amount={item.unitPrice}
                      currency={proforma.currency}
                    />
                  </td>
                  <td className="py-2.5 pr-3 text-right text-slate-600">
                    <MoneyDisplay
                      amount={item.taxAmount}
                      currency={proforma.currency}
                    />
                  </td>
                  <td className="py-2.5 text-right font-semibold text-slate-900">
                    <MoneyDisplay
                      amount={item.lineTotal}
                      currency={proforma.currency}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

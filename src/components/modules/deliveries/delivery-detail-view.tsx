"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  PackageCheck,
  Printer,
  Truck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { transitionDeliveryStatusAction } from "@/actions/delivery.actions";
import { deliveryStatusBadgeVariant } from "@/components/modules/deliveries/deliveries-list";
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
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  DeliveryOrderDetailData,
  DeliveryStatus,
} from "@/types/domain";

export function DeliveryDetailView({
  detail,
  canManage,
  canCancelFinal,
  showPricing,
}: {
  detail: DeliveryOrderDetailData;
  canManage: boolean;
  canCancelFinal: boolean;
  showPricing: boolean;
}) {
  const router = useRouter();
  const { deliveryOrder: sj, items, poFulfillmentSummary } = detail;
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const canCancelHere =
    sj.status !== "completed" &&
    sj.status !== "cancelled" &&
    (sj.status === "draft" || sj.status === "prepared"
      ? canManage
      : canCancelFinal);

  function runStatus(nextStatus: DeliveryStatus, reason?: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionDeliveryStatusAction({
        deliveryOrderId: sj.id,
        nextStatus,
        reason,
      });
      setFeedback(res);
      if (res.ok) {
        setCancelOpen(false);
        setCancelReason("");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <Link
            href="/deliveries"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Surat Jalan List
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {sj.sjNumber}
            </h1>
            <Badge variant={deliveryStatusBadgeVariant(sj.status)}>
              {sj.status}
            </Badge>
            {sj.isOverride ? (
              <Badge variant="warning">Over-Delivery Override</Badge>
            ) : null}
          </div>

          <p className="text-xs text-slate-500">
            {sj.customerName} ({sj.customerCode}) &middot; PO{" "}
            {showPricing ? (
              <Link
                href={`/purchase-orders/${sj.purchaseOrderId}`}
                className="font-mono text-blue-600 hover:underline"
              >
                {sj.poNumber}
              </Link>
            ) : (
              <span className="font-mono">{sj.poNumber}</span>
            )}
            {sj.externalPoNumber ? ` (${sj.externalPoNumber})` : ""}
            {sj.salesOrderId && sj.soNumber ? (
              <>
                {" "}
                &middot; SO{" "}
                <Link
                  href={`/sales-orders/${sj.salesOrderId}`}
                  className="font-mono text-blue-600 hover:underline"
                >
                  {sj.soNumber}
                </Link>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/deliveries/${sj.id}/print` as "/deliveries"}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Surat Jalan
          </Link>

          {(sj.status === "delivered" ||
            sj.status === "partial" ||
            sj.status === "completed") ? (
            <>
              <Link
                href={`/bast?sjId=${sj.id}` as "/deliveries"}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Create BAST
              </Link>
              <Link
                href={`/bast?tab=receipts&receiptSjId=${sj.id}` as "/deliveries"}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Record Tanda Terima
              </Link>
              {showPricing ? (
                <Link
                  href={`/invoices?sjId=${sj.id}` as "/invoices"}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  Create Invoice
                </Link>
              ) : null}
            </>
          ) : null}

          {canManage && sj.status === "draft" ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() => runStatus("prepared")}
              >
                <PackageCheck className="h-4 w-4" />
                Mark Prepared
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => runStatus("delivered")}
              >
                <Truck className="h-4 w-4" />
                Mark Delivered
              </Button>
            </>
          ) : null}

          {canManage && sj.status === "prepared" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("delivered")}
            >
              <Truck className="h-4 w-4" />
              Mark Delivered
            </Button>
          ) : null}

          {canManage && sj.status === "delivered" ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() => runStatus("partial")}
              >
                Mark Partial
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => runStatus("completed")}
              >
                <CheckCircle2 className="h-4 w-4" />
                Mark Completed
              </Button>
            </>
          ) : null}

          {canManage && sj.status === "partial" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("completed")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Mark Completed
            </Button>
          ) : null}

          {canCancelHere ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={isPending}
              onClick={() => setCancelOpen((v) => !v)}
            >
              <XCircle className="h-4 w-4" />
              Cancel SJ
            </Button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {!showPricing ? (
        <Alert variant="info" className="flex items-start gap-2.5">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="text-xs">
            PO unit price snapshots are hidden for Warehouse accounts per
            Business Rule 1.4.
          </p>
        </Alert>
      ) : null}

      {sj.isOverride ? (
        <Alert variant="warning" className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="text-xs">
            <p className="font-semibold">
              Authorized Over-Delivery Override Logged
            </p>
            <p className="mt-0.5">
              Reason: {sj.overrideReason ?? "Recorded in audit log."}
            </p>
          </div>
        </Alert>
      ) : null}

      {sj.cancellationReason ? (
        <Alert variant="destructive" className="text-xs">
          Cancelled: {sj.cancellationReason}
        </Alert>
      ) : null}

      {cancelOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Cancel Surat Jalan</CardTitle>
            <CardDescription>
              Blocked automatically if active BAST, Delivery Receipts, or
              Invoices reference this Surat Jalan.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Cancellation reason (min 5 characters)"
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
            <CardTitle className="text-sm">Destination &amp; Recipient</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">{sj.customerName}</p>
            <p>{sj.shippingAddress}</p>
            {sj.customerContactName ? (
              <p>PIC: {sj.customerContactName}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Dispatch &amp; Fleet</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">Date:</span>{" "}
              {sj.deliveryDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Driver:</span>{" "}
              {sj.driverName ?? "—"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Vehicle:</span>{" "}
              {sj.vehicleNumber ?? "—"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Expedition:</span>{" "}
              {sj.expeditionName ?? "—"}
              {sj.trackingNumber ? ` (${sj.trackingNumber})` : ""}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">PO Delivery Progress</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-600">
            <div className="flex items-center justify-between">
              <span>Overall PO Delivery:</span>
              <Badge
                variant={
                  poFulfillmentSummary.deliveryStatus === "completed"
                    ? "success"
                    : poFulfillmentSummary.deliveryStatus === "partial"
                      ? "warning"
                      : "secondary"
                }
              >
                {poFulfillmentSummary.deliveryStatus}
              </Badge>
            </div>
            <p>
              <span className="font-medium text-slate-800">Dispatched At:</span>{" "}
              {sj.dispatchedAt ? sj.dispatchedAt.slice(0, 10) : "—"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Delivered At:</span>{" "}
              {sj.deliveredAt ? sj.deliveredAt.slice(0, 10) : "—"}
            </p>
            {sj.notes ? (
              <p className="border-t border-slate-100 pt-1 text-slate-500">
                Note: {sj.notes}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Dispatched Line Items ({items.length})
          </CardTitle>
          <CardDescription>
            Quantities recorded on {sj.sjNumber}.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">SKU &amp; Item</th>
                <th className="py-2 pr-3 text-right">Qty Shipped</th>
                <th className="py-2 pr-3">Unit</th>
                {showPricing ? (
                  <th className="py-2 pr-3 text-right">PO Unit Snapshot</th>
                ) : null}
                <th className="py-2">Notes</th>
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
                  <td className="py-2.5 pr-3 text-right font-mono font-semibold text-slate-900">
                    {Number(item.quantity)}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">
                    {item.unitSnapshot}
                  </td>
                  {showPricing ? (
                    <td className="py-2.5 pr-3 text-right">
                      {item.unitPriceSnapshot !== null ? (
                        <MoneyDisplay
                          amount={item.unitPriceSnapshot}
                          currency="IDR"
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                  ) : null}
                  <td className="py-2.5 text-slate-500">{item.notes ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            PO SKU Fulfillment Summary ({sj.poNumber})
          </CardTitle>
          <CardDescription>
            Live ordered, allocated, delivered, and remaining balance across all
            Surat Jalan on this PO.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">SKU &amp; Item</th>
                <th className="py-2 pr-3 text-right">Ordered</th>
                <th className="py-2 pr-3 text-right">Allocated</th>
                <th className="py-2 pr-3 text-right">Delivered</th>
                <th className="py-2 pr-3 text-right">Remaining</th>
                <th className="py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {poFulfillmentSummary.items.map((row) => {
                const ordered = Number(row.orderedQty);
                const delivered = Number(row.deliveredQty);
                const remaining = Number(row.remainingQty);
                const done = delivered >= ordered;
                const part = !done && delivered > 0;
                return (
                  <tr key={row.purchaseOrderItemId}>
                    <td className="py-2.5 pr-3 text-slate-400">{row.lineNo}</td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">
                        {row.productNameSnapshot}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {row.skuSnapshot} &middot; {row.unitSnapshot}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {ordered}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-slate-600">
                      {Number(row.allocatedQty)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-medium text-slate-900">
                      {delivered} / {ordered}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold text-blue-700">
                      {remaining}
                    </td>
                    <td className="py-2.5 text-right">
                      <Badge
                        variant={done ? "success" : part ? "warning" : "secondary"}
                      >
                        {done ? "completed" : part ? "partial" : "pending"}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

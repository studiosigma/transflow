"use client";

import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  Play,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { transitionSalesOrderStatusAction } from "@/actions/sales-order.actions";
import {
  prStatusBadgeVariant,
  soStatusBadgeVariant,
} from "@/components/modules/sales-orders/sales-orders-workspace";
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
import type { SalesOrderDetailData } from "@/types/domain";

export function SoDetailView({
  detail,
  canManageSo,
  canProcessWarehouse,
  canCancelFinal,
  showPricing,
}: {
  detail: SalesOrderDetailData;
  canManageSo: boolean;
  canProcessWarehouse: boolean;
  canCancelFinal: boolean;
  showPricing: boolean;
}) {
  const router = useRouter();
  const { salesOrder: so, items, linkedPurchaseRequests } = detail;
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const canCancelHere =
    so.status !== "completed" &&
    so.status !== "cancelled" &&
    (so.status === "draft" ? canManageSo : canCancelFinal);

  function runStatus(
    nextStatus: "confirmed" | "processing" | "completed" | "cancelled",
    reason?: string,
  ) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionSalesOrderStatusAction({
        salesOrderId: so.id,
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
            href="/sales-orders"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sales Orders
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {so.soNumber}
            </h1>
            <Badge variant={soStatusBadgeVariant(so.status)}>{so.status}</Badge>
            {!showPricing ? (
              <Badge variant="warning">Warehouse View</Badge>
            ) : null}
          </div>
          <p className="text-xs text-slate-500">
            {so.customerName} ({so.customerCode}) &middot; Customer PO:{" "}
            {showPricing ? (
              <Link
                href={`/purchase-orders/${so.purchaseOrderId}`}
                className="font-mono text-blue-600 hover:underline"
              >
                {so.poNumber}
              </Link>
            ) : (
              <span className="font-mono">{so.poNumber}</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManageSo && so.status === "draft" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("confirmed")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Confirm Sales Order
            </Button>
          ) : null}

          {canProcessWarehouse && so.status === "confirmed" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => runStatus("processing")}
            >
              <Play className="h-4 w-4" />
              Start Processing
            </Button>
          ) : null}

          {(canManageSo || canProcessWarehouse) &&
          (so.status === "confirmed" || so.status === "processing") ? (
            <>
              <Link
                href={`/deliveries?soId=${so.id}` as "/deliveries"}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Create Surat Jalan
              </Link>
              <Link
                href={`/bast?poId=${so.purchaseOrderId}` as "/deliveries"}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Service BAST
              </Link>
            </>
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
              Cancel SO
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
            Financial pricing, discounts, and order totals are hidden for
            Warehouse accounts per Business Rule 1.4.
          </p>
        </Alert>
      ) : null}

      {cancelOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Cancel Sales Order</CardTitle>
            <CardDescription>
              Blocked if active Surat Jalan or BAST documents exist.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Input
              placeholder="Cancellation reason (min 5 characters)"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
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
            <CardTitle className="text-sm">Fulfillment Destination</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">{so.customerName}</p>
            <p>{so.shippingAddress}</p>
            {so.customerContactName ? (
              <p>PIC: {so.customerContactName}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Schedule &amp; Reference</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">SO Date:</span>{" "}
              {so.soDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Target Delivery:</span>{" "}
              {so.expectedDeliveryDate ?? "—"}
            </p>
            <p>
              <span className="font-medium text-slate-800">PO Reference:</span>{" "}
              {so.poNumber}
              {so.externalPoNumber ? ` (${so.externalPoNumber})` : ""}
            </p>
          </CardContent>
        </Card>

        {showPricing ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Financial Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Tax Base (DPP)</span>
                <MoneyDisplay
                  amount={so.taxBase ?? "0"}
                  currency={so.currency}
                />
              </div>
              <div className="flex justify-between">
                <span>Tax (PPN)</span>
                <MoneyDisplay
                  amount={so.taxTotal ?? "0"}
                  currency={so.currency}
                />
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-semibold text-slate-900">
                <span>Grand Total</span>
                <MoneyDisplay
                  amount={so.grandTotal ?? "0"}
                  currency={so.currency}
                />
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Order Line Items ({items.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">SKU &amp; Product</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3 text-right">Quantity</th>
                {showPricing ? (
                  <>
                    <th className="py-2 pr-3 text-right">Unit Price</th>
                    <th className="py-2 text-right">Line Total</th>
                  </>
                ) : null}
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
                  <td className="py-2.5 pr-3 capitalize text-slate-600">
                    {item.itemTypeSnapshot}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono font-medium">
                    {Number(item.quantity)} {item.unitSnapshot}
                  </td>
                  {showPricing ? (
                    <>
                      <td className="py-2.5 pr-3 text-right">
                        <MoneyDisplay
                          amount={item.unitPrice ?? "0"}
                          currency={so.currency}
                        />
                      </td>
                      <td className="py-2.5 text-right font-semibold text-slate-900">
                        <MoneyDisplay
                          amount={item.lineTotal ?? "0"}
                          currency={so.currency}
                        />
                      </td>
                    </>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Linked Purchase Requests ({linkedPurchaseRequests.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {linkedPurchaseRequests.length === 0 ? (
            <p className="text-xs text-slate-400">
              No supplier Purchase Requests linked to this Sales Order.
            </p>
          ) : (
            <div className="space-y-2">
              {linkedPurchaseRequests.map((pr) => (
                <div
                  key={pr.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <div>
                    <Link
                      href={`/purchase-requests/${pr.id}`}
                      className="font-mono font-semibold text-blue-600 hover:underline"
                    >
                      {pr.prNumber}
                    </Link>
                    <span className="ml-2 text-slate-500">
                      {pr.supplierName ?? "Supplier TBD"} &middot; {pr.prDate}
                    </span>
                  </div>
                  <Badge variant={prStatusBadgeVariant(pr.status)}>
                    {pr.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

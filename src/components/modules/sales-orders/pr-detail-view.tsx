"use client";

import { ArrowLeft, CheckCircle2, Lock, Send, Truck, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { transitionPurchaseRequestStatusAction } from "@/actions/sales-order.actions";
import { prStatusBadgeVariant } from "@/components/modules/sales-orders/sales-orders-workspace";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/errors/action-result";
import type { PurchaseRequestDetailData, UserRole } from "@/types/domain";

export function PrDetailView({
  detail,
  userRole,
  showPricing,
}: {
  detail: PurchaseRequestDetailData;
  userRole: UserRole;
  showPricing: boolean;
}) {
  const router = useRouter();
  const { purchaseRequest: pr, items } = detail;
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const isAdminOrSales = userRole === "admin" || userRole === "sales";
  const canSubmitOrReceive =
    userRole === "admin" || userRole === "sales" || userRole === "warehouse";

  function runStatus(
    nextStatus: "submitted" | "approved" | "ordered" | "received" | "cancelled",
    reason?: string,
  ) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionPurchaseRequestStatusAction({
        purchaseRequestId: pr.id,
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
            Back to Sales Orders &amp; PR
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {pr.prNumber}
            </h1>
            <Badge variant={prStatusBadgeVariant(pr.status)}>{pr.status}</Badge>
          </div>
          <p className="text-xs text-slate-500">
            PO: <span className="font-mono">{pr.poNumber}</span>
            {pr.soNumber ? ` · SO: ${pr.soNumber}` : ""}
            {pr.supplierName ? ` · Supplier: ${pr.supplierName}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canSubmitOrReceive && pr.status === "draft" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => runStatus("submitted")}
            >
              <Send className="h-4 w-4" />
              Submit PR
            </Button>
          ) : null}

          {isAdminOrSales &&
          (pr.status === "draft" || pr.status === "submitted") ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("approved")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Approve PR
            </Button>
          ) : null}

          {isAdminOrSales && pr.status === "approved" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("ordered")}
            >
              Mark Ordered
            </Button>
          ) : null}

          {canSubmitOrReceive && pr.status === "ordered" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("received")}
            >
              <Truck className="h-4 w-4" />
              Mark Received
            </Button>
          ) : null}

          {pr.status !== "received" &&
          pr.status !== "cancelled" &&
          (isAdminOrSales || (userRole === "warehouse" && pr.status === "draft")) ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={isPending}
              onClick={() => setCancelOpen((v) => !v)}
            >
              <XCircle className="h-4 w-4" />
              Cancel PR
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
            Estimated procurement cost is hidden for Warehouse accounts.
          </p>
        </Alert>
      ) : null}

      {cancelOpen ? (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row">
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Requested Procurement Items ({items.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">SKU &amp; Item</th>
                <th className="py-2 pr-3 text-right">Quantity</th>
                {showPricing ? (
                  <>
                    <th className="py-2 pr-3 text-right">Est. Unit Cost</th>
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
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {Number(item.quantity)} {item.unitSnapshot}
                  </td>
                  {showPricing ? (
                    <>
                      <td className="py-2.5 pr-3 text-right">
                        <MoneyDisplay
                          amount={item.estimatedUnitCost ?? "0"}
                          currency={pr.currency}
                        />
                      </td>
                      <td className="py-2.5 text-right font-semibold">
                        <MoneyDisplay
                          amount={item.lineTotal ?? "0"}
                          currency={pr.currency}
                        />
                      </td>
                    </>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>

          {showPricing && pr.estimatedTotal !== null ? (
            <div className="mt-4 flex justify-end border-t border-slate-200 pt-3 text-sm font-semibold">
              <span>
                Estimated Total:{" "}
                <MoneyDisplay amount={pr.estimatedTotal} currency={pr.currency} />
              </span>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

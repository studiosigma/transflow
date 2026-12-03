"use client";

import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Lock,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  archivePurchaseOrderDocumentAction,
  transitionPurchaseOrderStatusAction,
  updatePurchaseOrderAction,
  uploadPurchaseOrderDocumentAction,
} from "@/actions/purchase-order.actions";
import { createSalesOrderAction } from "@/actions/sales-order.actions";
import { PoEditor } from "@/components/modules/purchase-orders/po-editor";
import { poStatusBadgeVariant } from "@/components/modules/purchase-orders/purchase-orders-list";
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
  CustomerContact,
  CustomerListItem,
  ProductCatalogItem,
  PurchaseOrderDetailData,
  TaxCalculationMode,
  TaxRate,
} from "@/types/domain";

export function PoDetailView({
  detail,
  customers,
  contacts,
  products,
  taxRates,
  defaultTaxRateId,
  taxCalculationMode,
  defaultPaymentTermsDays,
  canManage,
  canCancelFinal,
}: {
  detail: PurchaseOrderDetailData;
  customers: CustomerListItem[];
  contacts: CustomerContact[];
  products: ProductCatalogItem[];
  taxRates: TaxRate[];
  defaultTaxRateId: string | null;
  taxCalculationMode: TaxCalculationMode;
  defaultPaymentTermsDays: number;
  canManage: boolean;
  canCancelFinal: boolean;
}) {
  const router = useRouter();
  const {
    purchaseOrder: po,
    items,
    sourceDocument,
    attachments,
    customerAddress,
    customerNpwp,
    linkedSalesOrders = [],
    linkedPurchaseRequests = [],
  } = detail;

  const [editing, setEditing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  const isLocked = po.status !== "received";
  const canCancelHere =
    po.status !== "completed" &&
    po.status !== "cancelled" &&
    (po.status === "received" ? canManage : canCancelFinal);

  function runStatusAction(
    nextStatus: "verified" | "completed" | "cancelled",
    reason?: string,
  ) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionPurchaseOrderStatusAction({
        purchaseOrderId: po.id,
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

  function handleDocUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const fd = new FormData(formEl);
    setFeedback(null);
    startTransition(async () => {
      const res = await uploadPurchaseOrderDocumentAction(po.id, fd);
      setFeedback(res);
      if (res.ok) {
        formEl.reset();
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <Link
            href="/purchase-orders"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Customer POs
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {po.poNumber}
            </h1>
            {po.externalPoNumber ? (
              <Badge variant="secondary" className="font-mono">
                Ext: {po.externalPoNumber}
              </Badge>
            ) : null}
            <Badge variant={poStatusBadgeVariant(po.status)}>{po.status}</Badge>
          </div>
          <p className="text-xs text-slate-500">
            {po.customerName} ({po.customerCode})
            {po.quotationId && po.quotationNumber ? (
              <>
                {" "}
                &middot; From Quotation{" "}
                <Link
                  href={`/quotations/${po.quotationId}`}
                  className="font-mono text-blue-600 hover:underline"
                >
                  {po.quotationNumber}
                </Link>
              </>
            ) : (
              " · Direct Manual PO"
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && !isLocked ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditing((v) => !v)}
              >
                <Edit3 className="h-4 w-4" />
                {editing ? "Close Editor" : "Edit PO"}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => runStatusAction("verified")}
              >
                <CheckCircle2 className="h-4 w-4" />
                Verify PO
              </Button>
            </>
          ) : null}

          {canManage &&
          (po.status === "verified" ||
            po.status === "processing" ||
            po.status === "partial") ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => {
                  setFeedback(null);
                  startTransition(async () => {
                    const res = await createSalesOrderAction({
                      purchaseOrderId: po.id,
                      soDate: new Date().toISOString().slice(0, 10),
                      expectedDeliveryDate: po.expectedDeliveryDate,
                      shippingAddress: po.shippingAddress,
                    });
                    setFeedback(res);
                    if (res.ok && res.data?.id) {
                      router.push(
                        `/sales-orders/${res.data.id}` as "/sales-orders",
                      );
                      router.refresh();
                    }
                  });
                }}
              >
                Create Sales Order
              </Button>
              <Link
                href={`/deliveries?poId=${po.id}` as "/deliveries"}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Create Surat Jalan
              </Link>
              <Link
                href={`/invoices?poId=${po.id}` as "/invoices"}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Create Invoice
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
              Cancel PO
            </Button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {isLocked ? (
        <Alert variant="info" className="flex items-start gap-2.5">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="text-xs">
            <p className="font-semibold">
              PO Financial Anchor Locked ({po.status.toUpperCase()})
            </p>
            <p className="mt-0.5">
              Items, quantities, and unit prices are immutable once verified or
              processed.
              {po.cancellationReason
                ? ` Cancellation reason: ${po.cancellationReason}`
                : ""}
            </p>
            {linkedSalesOrders.length > 0 ||
            linkedPurchaseRequests.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-3">
                {linkedSalesOrders.length > 0 ? (
                  <span>
                    Sales Orders:{" "}
                    {linkedSalesOrders.map((so, idx) => (
                      <span key={so.id}>
                        {idx > 0 ? ", " : ""}
                        <Link
                          href={`/sales-orders/${so.id}`}
                          className="font-mono font-semibold underline"
                        >
                          {so.soNumber} ({so.status})
                        </Link>
                      </span>
                    ))}
                  </span>
                ) : null}
                {linkedPurchaseRequests.length > 0 ? (
                  <span>
                    Purchase Requests:{" "}
                    {linkedPurchaseRequests.map((pr, idx) => (
                      <span key={pr.id}>
                        {idx > 0 ? ", " : ""}
                        <Link
                          href={`/purchase-requests/${pr.id}`}
                          className="font-mono font-semibold underline"
                        >
                          {pr.prNumber} ({pr.status})
                        </Link>
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </Alert>
      ) : null}

      {cancelOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Cancel Customer PO</CardTitle>
            <CardDescription>
              PO cannot be cancelled if active Sales Orders, Deliveries, BAST,
              Invoices, or Payments exist.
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
              onClick={() => runStatusAction("cancelled", cancelReason)}
            >
              Confirm Cancel PO
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {editing && !isLocked && canManage ? (
        <PoEditor
          customers={customers}
          contacts={contacts}
          products={products}
          taxRates={taxRates}
          defaultTaxRateId={defaultTaxRateId}
          taxCalculationMode={taxCalculationMode}
          defaultPaymentTermsDays={defaultPaymentTermsDays}
          currency={po.currency}
          initialDetail={detail}
          submitLabel="Save Customer PO Changes"
          onSubmitPayload={updatePurchaseOrderAction}
          onSuccess={(res) => {
            setFeedback(res);
            setEditing(false);
            router.refresh();
          }}
          onCancel={() => setEditing(false)}
        />
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Customer &amp; Addresses</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">{po.customerName}</p>
            <p>
              <span className="font-medium text-slate-800">Shipping:</span>{" "}
              {po.shippingAddress}
            </p>
            <p>
              <span className="font-medium text-slate-800">Billing:</span>{" "}
              {po.billingAddress ?? customerAddress ?? "—"}
            </p>
            {customerNpwp ? <p>NPWP: {customerNpwp}</p> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Order Metadata</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">PO Date:</span>{" "}
              {po.poDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Expected Delivery:</span>{" "}
              {po.expectedDeliveryDate ?? "—"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Payment Terms:</span>{" "}
              {po.paymentTermsLabel}
            </p>
            <p>
              <span className="font-medium text-slate-800">Customer PIC:</span>{" "}
              {po.customerContactName ?? "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">PO Value Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <MoneyDisplay amount={po.subtotal} currency={po.currency} />
            </div>
            <div className="flex justify-between">
              <span>Discount</span>
              <MoneyDisplay amount={po.discountTotal} currency={po.currency} />
            </div>
            <div className="flex justify-between">
              <span>Tax Base (DPP)</span>
              <MoneyDisplay amount={po.taxBase} currency={po.currency} />
            </div>
            <div className="flex justify-between">
              <span>Tax (PPN)</span>
              <MoneyDisplay amount={po.taxTotal} currency={po.currency} />
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-semibold text-slate-900">
              <span>PO Grand Total</span>
              <MoneyDisplay amount={po.grandTotal} currency={po.currency} />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">
              PO Line Items ({items.length})
            </CardTitle>
            <CardDescription>
              Frozen unit prices, cost snapshots, and tax rates carried forward
              into Sales Orders, Deliveries, and Invoices.
            </CardDescription>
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
                    <td className="py-2.5 pr-3 text-slate-400">
                      {item.lineNo}
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">
                        {item.productNameSnapshot}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-mono">{item.skuSnapshot}</span>
                        {item.quotationItemId ? (
                          <Badge variant="info" className="text-[10px]">
                            From QT
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {Number(item.quantity)} {item.unitSnapshot}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      <MoneyDisplay
                        amount={item.unitPrice}
                        currency={po.currency}
                      />
                    </td>
                    <td className="py-2.5 pr-3 text-right text-slate-600">
                      <MoneyDisplay
                        amount={item.taxAmount}
                        currency={po.currency}
                      />
                    </td>
                    <td className="py-2.5 text-right font-semibold text-slate-900">
                      <MoneyDisplay
                        amount={item.lineTotal}
                        currency={po.currency}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Customer PO Document Archive ({attachments.length})
            </CardTitle>
            <CardDescription>
              Signed Customer PO PDF and supporting documents linked to this
              transaction.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {attachments.length === 0 ? (
              <p className="text-xs text-slate-400">
                No Customer PO PDF uploaded yet.
              </p>
            ) : (
              attachments.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800">
                        {doc.fileName}
                      </p>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                        <span>{doc.documentType}</span>
                        {sourceDocument?.id === doc.id ? (
                          <Badge variant="info" className="text-[10px]">
                            Source PO
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <a
                      href={`/api/documents/${doc.id}/download`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center rounded border border-slate-200 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="mr-1 h-3 w-3" />
                      Open
                    </a>
                    {canManage ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => {
                          setFeedback(null);
                          startTransition(async () => {
                            const res =
                              await archivePurchaseOrderDocumentAction(
                                po.id,
                                doc.id,
                              );
                            setFeedback(res);
                            if (res.ok) router.refresh();
                          });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))
            )}

            {canManage ? (
              <form
                onSubmit={handleDocUpload}
                className="space-y-2 border-t border-slate-200 pt-3"
              >
                <Input
                  type="file"
                  name="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  required
                />
                <Input name="notes" placeholder="Note (e.g. Signed PO PDF)" />
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={isPending}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload PO PDF
                </Button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

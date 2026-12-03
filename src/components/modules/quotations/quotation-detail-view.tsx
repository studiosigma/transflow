"use client";

import {
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Edit3,
  Lock,
  MessageSquare,
  Printer,
  Send,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { convertQuotationToPoAction } from "@/actions/purchase-order.actions";
import {
  duplicateQuotationAction,
  transitionQuotationStatusAction,
  updateQuotationAction,
} from "@/actions/quotation.actions";
import { QuotationEditor } from "@/components/modules/quotations/quotation-editor";
import { quotationStatusBadgeVariant } from "@/components/modules/quotations/quotations-list";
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
  QuotationDetailData,
  TaxCalculationMode,
  TaxRate,
} from "@/types/domain";

export function QuotationDetailView({
  detail,
  customers,
  contacts,
  products,
  taxRates,
  defaultTaxRateId,
  taxCalculationMode,
  defaultPaymentTermsDays,
  canManage,
}: {
  detail: QuotationDetailData;
  customers: CustomerListItem[];
  contacts: CustomerContact[];
  products: ProductCatalogItem[];
  taxRates: TaxRate[];
  defaultTaxRateId: string | null;
  taxCalculationMode: TaxCalculationMode;
  defaultPaymentTermsDays: number;
  canManage: boolean;
}) {
  const router = useRouter();
  const {
    quotation,
    items,
    customerAddress,
    customerNpwp,
    linkedPurchaseOrders = [],
  } = detail;
  const [editing, setEditing] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [convertOpen, setConvertOpen] = useState(false);
  const [externalPoNumber, setExternalPoNumber] = useState("");
  const [poDate, setPoDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  const isImmutable =
    quotation.status === "approved" ||
    quotation.status === "rejected" ||
    quotation.status === "expired";

  function runTransition(
    nextStatus: "sent" | "negotiation" | "approved" | "rejected" | "expired",
    reason?: string,
  ) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionQuotationStatusAction({
        quotationId: quotation.id,
        nextStatus,
        reason,
      });
      setFeedback(res);
      if (res.ok) {
        setRejectOpen(false);
        setRejectReason("");
        router.refresh();
      }
    });
  }

  function handleDuplicate() {
    setFeedback(null);
    startTransition(async () => {
      const res = await duplicateQuotationAction(quotation.id);
      setFeedback(res);
      if (res.ok && res.data?.id) {
        router.push(`/quotations/${res.data.id}` as "/quotations");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <Link
            href="/quotations"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Quotations
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {quotation.quotationNumber}
            </h1>
            <Badge variant="secondary">Rev. {quotation.revisionNo}</Badge>
            <Badge
              variant={quotationStatusBadgeVariant(quotation.effectiveStatus)}
            >
              {quotation.effectiveStatus}
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            {quotation.customerName} ({quotation.customerCode})
            {quotation.customerContactName
              ? ` · PIC: ${quotation.customerContactName}`
              : ""}
            {` · Valid until ${quotation.validUntil}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/quotations/${quotation.id}/print`}>
            <Button variant="outline" size="sm">
              <Printer className="h-4 w-4" />
              Print / PDF
            </Button>
          </Link>

          {canManage ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={handleDuplicate}
              >
                <Copy className="h-4 w-4" />
                Duplicate
              </Button>

              {!isImmutable ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEditing((v) => !v)}
                >
                  <Edit3 className="h-4 w-4" />
                  {editing ? "Close Editor" : "Edit"}
                </Button>
              ) : null}

              {quotation.status === "draft" ||
              quotation.status === "negotiation" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => runTransition("sent")}
                >
                  <Send className="h-4 w-4" />
                  Mark Sent
                </Button>
              ) : null}

              {quotation.status === "sent" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => runTransition("negotiation")}
                >
                  <MessageSquare className="h-4 w-4" />
                  Negotiation
                </Button>
              ) : null}

              {!isImmutable ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isPending}
                    onClick={() => runTransition("approved")}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isPending}
                    onClick={() => setRejectOpen((v) => !v)}
                  >
                    <XCircle className="h-4 w-4" />
                    Reject
                  </Button>
                </>
              ) : null}

              {quotation.status === "approved" ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setConvertOpen((v) => !v)}
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  Convert to Customer PO
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {isImmutable ? (
        <Alert variant="info" className="flex items-start gap-2.5">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="text-xs">
            <p className="font-semibold">
              Finalized Quotation ({quotation.status.toUpperCase()})
            </p>
            <p className="mt-0.5">
              This quotation is immutable.{" "}
              {quotation.rejectedReason
                ? `Rejection reason: ${quotation.rejectedReason}. `
                : ""}
              {quotation.status === "approved"
                ? "Ready to convert into a Customer PO while preserving all price snapshots."
                : "Use Duplicate to issue a revised draft quotation."}
            </p>
            {linkedPurchaseOrders.length > 0 ? (
              <p className="mt-1">
                Linked Customer POs:{" "}
                {linkedPurchaseOrders.map((po, idx) => (
                  <span key={po.id}>
                    {idx > 0 ? ", " : ""}
                    <Link
                      href={`/purchase-orders/${po.id}`}
                      className="font-mono font-semibold underline"
                    >
                      {po.poNumber} ({po.status})
                    </Link>
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        </Alert>
      ) : null}

      {convertOpen && quotation.status === "approved" && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">
              Convert Quotation to Customer PO
            </CardTitle>
            <CardDescription>
              Copies all items, quantities, and frozen prices from{" "}
              {quotation.quotationNumber} into a new Customer PO.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Input
              placeholder="External Customer PO # (optional)"
              value={externalPoNumber}
              onChange={(e) => setExternalPoNumber(e.target.value)}
            />
            <Input
              type="date"
              className="sm:w-44"
              value={poDate}
              onChange={(e) => setPoDate(e.target.value)}
            />
            <Button
              type="button"
              disabled={isPending}
              onClick={() => {
                setFeedback(null);
                startTransition(async () => {
                  const res = await convertQuotationToPoAction({
                    quotationId: quotation.id,
                    externalPoNumber: externalPoNumber || null,
                    poDate,
                  });
                  setFeedback(res);
                  if (res.ok && res.data?.id) {
                    router.push(
                      `/purchase-orders/${res.data.id}` as "/purchase-orders",
                    );
                    router.refresh();
                  }
                });
              }}
            >
              {isPending ? "Converting..." : "Create Customer PO"}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {rejectOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Reject Quotation</CardTitle>
            <CardDescription>
              Provide a mandatory reason recorded in the Audit Log.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Input
              placeholder="Reason for rejection (e.g. Budget exceeded / lost tender)"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
            <Button
              type="button"
              variant="destructive"
              disabled={isPending || !rejectReason.trim()}
              onClick={() => runTransition("rejected", rejectReason)}
            >
              Confirm Reject
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {editing && !isImmutable && canManage ? (
        <QuotationEditor
          customers={customers}
          contacts={contacts}
          products={products}
          taxRates={taxRates}
          defaultTaxRateId={defaultTaxRateId}
          taxCalculationMode={taxCalculationMode}
          defaultPaymentTermsDays={defaultPaymentTermsDays}
          currency={quotation.currency}
          initialDetail={detail}
          lockCustomer={quotation.status !== "draft"}
          submitLabel="Save Quotation Changes"
          onSubmitPayload={updateQuotationAction}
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
            <CardTitle className="text-sm">Customer Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">
              {quotation.customerName}
            </p>
            <p>{customerAddress ?? "—"}</p>
            {customerNpwp ? <p>NPWP: {customerNpwp}</p> : null}
            {quotation.customerContactName ? (
              <p>Attn: {quotation.customerContactName}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Commercial Terms</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">Issued:</span>{" "}
              {quotation.quotationDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Valid Until:</span>{" "}
              {quotation.validUntil}
            </p>
            <p>
              <span className="font-medium text-slate-800">Payment Terms:</span>{" "}
              {quotation.paymentTermsLabel}
            </p>
            <p>
              <span className="font-medium text-slate-800">Sales Person:</span>{" "}
              {quotation.salesPersonName ?? "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Financial Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <MoneyDisplay
                amount={quotation.subtotal}
                currency={quotation.currency}
              />
            </div>
            <div className="flex justify-between">
              <span>Discount</span>
              <MoneyDisplay
                amount={quotation.discountTotal}
                currency={quotation.currency}
              />
            </div>
            <div className="flex justify-between">
              <span>Tax Base (DPP)</span>
              <MoneyDisplay
                amount={quotation.taxBase}
                currency={quotation.currency}
              />
            </div>
            <div className="flex justify-between">
              <span>Tax (PPN)</span>
              <MoneyDisplay
                amount={quotation.taxTotal}
                currency={quotation.currency}
              />
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-semibold text-slate-900">
              <span>Grand Total</span>
              <MoneyDisplay
                amount={quotation.grandTotal}
                currency={quotation.currency}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Quoted Line Items ({items.length})
          </CardTitle>
          <CardDescription>
            Unit price, cost snapshot, discount, and tax rate frozen per line.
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
                <th className="py-2 pr-3 text-right">Discount</th>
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
                    {item.descriptionSnapshot ? (
                      <p className="text-[11px] text-slate-500">
                        {item.descriptionSnapshot}
                      </p>
                    ) : null}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {Number(item.quantity)} {item.unitSnapshot}
                  </td>
                  <td className="py-2.5 pr-3 text-right">
                    <MoneyDisplay
                      amount={item.unitPrice}
                      currency={quotation.currency}
                    />
                  </td>
                  <td className="py-2.5 pr-3 text-right text-slate-600">
                    <MoneyDisplay
                      amount={item.discountAmount}
                      currency={quotation.currency}
                    />
                  </td>
                  <td className="py-2.5 pr-3 text-right text-slate-600">
                    <MoneyDisplay
                      amount={item.taxAmount}
                      currency={quotation.currency}
                    />
                    <span className="block text-[10px] text-slate-400">
                      ({Number(item.taxRatePercent).toFixed(1)}%)
                    </span>
                  </td>
                  <td className="py-2.5 text-right font-semibold text-slate-900">
                    <MoneyDisplay
                      amount={item.lineTotal}
                      currency={quotation.currency}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {quotation.termsAndConditions || quotation.notes ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Terms &amp; Notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-600 whitespace-pre-line">
            {quotation.termsAndConditions ? (
              <p>{quotation.termsAndConditions}</p>
            ) : null}
            {quotation.notes ? (
              <p className="text-slate-500">Notes: {quotation.notes}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

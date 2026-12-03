"use client";

import {
  CheckCircle2,
  Download,
  FileText,
  Plus,
  Printer,
  Search,
  Upload,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  cancelReceiptAction,
  issueKwitansiAction,
  transitionPaymentStatusAction,
  uploadPaymentProofAction,
} from "@/actions/payment.actions";
import {
  type PayableInvoiceOption,
  PaymentRecorder,
} from "@/components/modules/payments/payment-recorder";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  ReceiptRecord,
} from "@/types/domain";

export function paymentStatusBadgeVariant(status: PaymentStatus) {
  switch (status) {
    case "confirmed":
      return "success" as const;
    case "pending":
      return "warning" as const;
    case "reversed":
    case "cancelled":
      return "destructive" as const;
  }
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: "Bank Transfer",
  virtual_account: "Virtual Account",
  cheque: "Cheque",
  giro: "Giro",
  cash: "Cash",
  other: "Other",
};

type PendingAction =
  | { kind: "reverse"; payment: PaymentRecord }
  | { kind: "cancel_payment"; payment: PaymentRecord }
  | { kind: "cancel_receipt"; receipt: ReceiptRecord };

export function PaymentsWorkspace({
  payments,
  receipts,
  payableInvoices,
  initialTab,
  initialInvoiceId,
  canManagePayments,
  canManageReceipts,
  defaultIssuerName,
}: {
  payments: PaymentRecord[];
  receipts: ReceiptRecord[];
  payableInvoices: PayableInvoiceOption[];
  initialTab: "payments" | "receipts";
  initialInvoiceId?: string;
  canManagePayments: boolean;
  canManageReceipts: boolean;
  defaultIssuerName: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"payments" | "receipts">(initialTab);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showRecorder, setShowRecorder] = useState(() =>
    Boolean(canManagePayments && initialInvoiceId),
  );
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  const kpis = useMemo(() => {
    let confirmedTotal = 0;
    let pendingTotal = 0;
    let withoutReceipt = 0;
    for (const p of payments) {
      if (p.status === "confirmed") {
        confirmedTotal += Number(p.amount);
        if (!p.activeReceiptId) withoutReceipt += 1;
      }
      if (p.status === "pending") pendingTotal += Number(p.amount);
    }
    const outstanding = payableInvoices.reduce(
      (acc, i) => acc + Number(i.outstandingAmount),
      0,
    );
    return { confirmedTotal, pendingTotal, withoutReceipt, outstanding };
  }, [payments, payableInvoices]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.paymentNumber.toLowerCase().includes(q) ||
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.poNumber.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        (p.referenceNumber ?? "").toLowerCase().includes(q)
      );
    });
  }, [payments, search, statusFilter]);

  const filteredReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receipts.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.receiptNumber.toLowerCase().includes(q) ||
        r.paymentNumber.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q)
      );
    });
  }, [receipts, search, statusFilter]);

  function run(fn: () => Promise<ActionResult<unknown>>) {
    setFeedback(null);
    startTransition(async () => {
      const res = await fn();
      setFeedback(res);
      if (res.ok) {
        setPendingAction(null);
        setReason("");
        router.refresh();
      }
    });
  }

  function confirmPendingAction() {
    if (!pendingAction) return;
    if (pendingAction.kind === "cancel_receipt") {
      run(() =>
        cancelReceiptAction({
          receiptId: pendingAction.receipt.id,
          reason,
        }),
      );
    } else {
      run(() =>
        transitionPaymentStatusAction({
          paymentId: pendingAction.payment.id,
          nextStatus:
            pendingAction.kind === "reverse" ? "reversed" : "cancelled",
          reason,
        }),
      );
    }
  }

  function handleProofUpload(
    paymentId: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    run(() => uploadPaymentProofAction(paymentId, fd));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Payments &amp; Kwitansi
          </h1>
          <p className="text-sm text-slate-500">
            Record full/partial settlements, track outstanding balances, and
            issue official Kwitansi receipts.
          </p>
        </div>
        {canManagePayments ? (
          <Button type="button" onClick={() => setShowRecorder((v) => !v)}>
            <Plus className="h-4 w-4" />
            {showRecorder ? "Hide Form" : "Record Payment"}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Confirmed Collections
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-bold text-emerald-700">
            <MoneyDisplay amount={kpis.confirmedTotal.toFixed(2)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Pending Clearing
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-bold text-amber-700">
            <MoneyDisplay amount={kpis.pendingTotal.toFixed(2)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Total Outstanding (AR)
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-bold text-blue-700">
            <MoneyDisplay amount={kpis.outstanding.toFixed(2)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Confirmed w/o Kwitansi
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-slate-900">
            {kpis.withoutReceipt}
          </CardContent>
        </Card>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {showRecorder && canManagePayments ? (
        <PaymentRecorder
          payableInvoices={payableInvoices}
          initialInvoiceId={initialInvoiceId}
          canIssueReceipt={canManageReceipts}
          defaultIssuerName={defaultIssuerName}
          onSuccess={() => setShowRecorder(false)}
          onCancel={() => setShowRecorder(false)}
        />
      ) : null}

      {pendingAction ? (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle className="text-sm">
              {pendingAction.kind === "reverse"
                ? `Reverse Payment ${pendingAction.payment.paymentNumber}`
                : pendingAction.kind === "cancel_payment"
                  ? `Cancel Pending Payment ${pendingAction.payment.paymentNumber}`
                  : `Cancel Kwitansi ${pendingAction.receipt.receiptNumber}`}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (min 5 characters)"
            />
            <Button
              type="button"
              variant="destructive"
              disabled={isPending || reason.trim().length < 5}
              onClick={confirmPendingAction}
            >
              Confirm
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPendingAction(null);
                setReason("");
              }}
            >
              Close
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={tab === "payments" ? "default" : "outline"}
          onClick={() => {
            setTab("payments");
            setStatusFilter("all");
          }}
        >
          <Wallet className="h-4 w-4" />
          Payments ({payments.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "receipts" ? "default" : "outline"}
          onClick={() => {
            setTab("receipts");
            setStatusFilter("all");
          }}
        >
          <FileText className="h-4 w-4" />
          Kwitansi ({receipts.length})
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">
            {tab === "payments"
              ? `Payment Ledger (${filteredPayments.length})`
              : `Kwitansi Register (${filteredReceipts.length})`}
          </CardTitle>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search #, invoice, reference..."
                className="pl-8"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-40"
            >
              <option value="all">All Statuses</option>
              {tab === "payments" ? (
                <>
                  <option value="pending">Pending</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="reversed">Reversed</option>
                  <option value="cancelled">Cancelled</option>
                </>
              ) : (
                <>
                  <option value="issued">Issued</option>
                  <option value="cancelled">Cancelled</option>
                </>
              )}
            </Select>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          {tab === "payments" ? (
            filteredPayments.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No payments recorded yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Payment #</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Invoice / Customer</th>
                    <th className="py-2 pr-3">Method / Ref</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pr-3">Proof</th>
                    <th className="py-2 pr-3">Kwitansi</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                        {p.paymentNumber}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {p.paymentDate}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Link
                          href={`/invoices/${p.invoiceId}` as "/invoices"}
                          className="font-mono text-blue-600 hover:underline"
                        >
                          {p.invoiceNumber}
                        </Link>
                        <p className="text-[11px] text-slate-500">
                          {p.customerName}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        <p>{PAYMENT_METHOD_LABELS[p.paymentMethod]}</p>
                        <p className="font-mono text-[11px] text-slate-400">
                          {[p.bankName, p.referenceNumber]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold">
                        <MoneyDisplay amount={p.amount} currency={p.currency} />
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {p.attachmentDocumentId ? (
                            <a
                              href={`/api/documents/${p.attachmentDocumentId}/download`}
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                            >
                              <Download className="h-3 w-3" />
                              Slip
                            </a>
                          ) : null}
                          {canManagePayments &&
                          (p.status === "pending" ||
                            p.status === "confirmed") ? (
                            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100">
                              <Upload className="h-3 w-3" />
                              <span>
                                {p.attachmentDocumentId ? "Replace" : "Upload"}
                              </span>
                              <input
                                type="file"
                                accept=".pdf,image/png,image/jpeg,image/webp"
                                className="hidden"
                                disabled={isPending}
                                onChange={(e) => handleProofUpload(p.id, e)}
                              />
                            </label>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {p.activeReceiptId && p.activeReceiptNumber ? (
                          <Link
                            href={
                              `/receipts/${p.activeReceiptId}/print` as "/payments"
                            }
                            className="font-mono text-blue-600 hover:underline"
                          >
                            {p.activeReceiptNumber}
                          </Link>
                        ) : canManageReceipts && p.status === "confirmed" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() =>
                              run(() =>
                                issueKwitansiAction({
                                  paymentId: p.id,
                                  issuerName: defaultIssuerName,
                                }),
                              )
                            }
                          >
                            Issue KW
                          </Button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={paymentStatusBadgeVariant(p.status)}>
                          {p.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex gap-1.5">
                          {canManagePayments && p.status === "pending" ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isPending}
                                onClick={() =>
                                  run(() =>
                                    transitionPaymentStatusAction({
                                      paymentId: p.id,
                                      nextStatus: "confirmed",
                                    }),
                                  )
                                }
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Confirm
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                onClick={() =>
                                  setPendingAction({
                                    kind: "cancel_payment",
                                    payment: p,
                                  })
                                }
                              >
                                Cancel
                              </Button>
                            </>
                          ) : null}
                          {canManagePayments && p.status === "confirmed" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              onClick={() =>
                                setPendingAction({ kind: "reverse", payment: p })
                              }
                            >
                              Reverse
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : filteredReceipts.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No Kwitansi issued yet.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Kwitansi #</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Payment / Invoice</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 pr-3">Terbilang</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReceipts.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                      {r.receiptNumber}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {r.receiptDate}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">
                      <p>{r.paymentNumber}</p>
                      <Link
                        href={`/invoices/${r.invoiceId}` as "/invoices"}
                        className="text-[11px] text-blue-600 hover:underline"
                      >
                        {r.invoiceNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {r.customerName}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold">
                      <MoneyDisplay amount={r.amount} currency={r.currency} />
                    </td>
                    <td className="max-w-xs py-2.5 pr-3 text-[11px] italic text-slate-500">
                      {r.amountInWords}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={r.status === "issued" ? "success" : "destructive"}
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <Link
                          href={`/receipts/${r.id}/print` as "/payments"}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Printer className="h-3 w-3" />
                          Print
                        </Link>
                        {canManageReceipts && r.status === "issued" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() =>
                              setPendingAction({
                                kind: "cancel_receipt",
                                receipt: r,
                              })
                            }
                          >
                            Cancel
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileMinus2,
  FilePlus2,
  FileUp,
  Lock,
  Printer,
  RotateCcw,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  createAdjustmentNoteAction,
  reissueCancelledInvoiceAction,
  transitionAdjustmentNoteStatusAction,
  transitionInvoiceStatusAction,
} from "@/actions/invoice.actions";
import {
  type EligibleRefDoc,
  InvoiceBuilder,
} from "@/components/modules/invoices/invoice-builder";
import {
  adjustmentStatusBadgeVariant,
  invoiceStatusBadgeVariant,
} from "@/components/modules/invoices/invoices-workspace";
import { taxInvoiceStatusBadgeVariant } from "@/components/modules/tax-invoices/tax-invoices-list";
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
import { formatCurrency } from "@/lib/decimal/money";
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  AdjustmentNoteRecord,
  BankAccountInfo,
  InvoiceDetailData,
  InvoiceStatus,
} from "@/types/domain";

export function InvoiceDetailView({
  detail,
  sjs,
  basts,
  billingDocs = [],
  companyName = "",
  bankAccounts = [],
  requireDeliveryBeforeInvoice,
  allowOverInvoiceWithOverride,
  canManageInvoices,
  canManageAdjustments,
  canManageTaxInvoices,
  canOverrideQty,
  canOverridePrice,
  canCancelFinal,
}: {
  detail: InvoiceDetailData;
  sjs: EligibleRefDoc[];
  basts: EligibleRefDoc[];
  billingDocs?: { id: string; documentType: string; fileName: string }[];
  companyName?: string;
  bankAccounts?: BankAccountInfo[];
  requireDeliveryBeforeInvoice: boolean;
  allowOverInvoiceWithOverride: boolean;
  canManageInvoices: boolean;
  canManageAdjustments: boolean;
  canManageTaxInvoices: boolean;
  canOverrideQty: boolean;
  canOverridePrice: boolean;
  canCancelFinal: boolean;
}) {
  const router = useRouter();
  const {
    invoice,
    items,
    creditNotes,
    debitNotes,
    taxInvoices,
    poAvailability,
    poGrandTotal,
    mismatches,
  } = detail;

  const poDocs = billingDocs.filter((d) => d.documentType === "customer_po");
  const deliveryReceiptDocs = billingDocs.filter(
    (d) => d.documentType === "delivery_receipt",
  );
  const activeTaxInvoices = taxInvoices.filter((t) => t.status !== "cancelled");
  const taxInvoiceWithPdf = activeTaxInvoices.find((t) => t.documentId);
  const requiresMeterai =
    invoice.currency === "IDR" && Number(invoice.netInvoiceTotal) > 5_000_000;
  const isInvoiceIssued =
    invoice.status !== "draft" && invoice.status !== "cancelled";
  const hasPoReady = poDocs.length > 0 || Boolean(invoice.externalPoNumber);
  const hasSjSignedReady = deliveryReceiptDocs.length > 0;
  const hasTaxReady = activeTaxInvoices.length > 0;
  const readyCount = [
    hasPoReady,
    hasSjSignedReady,
    isInvoiceIssued,
    hasTaxReady,
  ].filter(Boolean).length;

  const isLocked = invoice.status !== "draft";
  const isFinalActive =
    invoice.status === "issued" ||
    invoice.status === "partially_paid" ||
    invoice.status === "paid" ||
    invoice.status === "overdue";

  const canCancelHere =
    invoice.status !== "cancelled" &&
    (invoice.status === "draft" ? canManageInvoices : canCancelFinal);

  const [editing, setEditing] = useState(false);
  const [copiedBillingMsg, setCopiedBillingMsg] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [adjMode, setAdjMode] = useState<"none" | "credit_note" | "debit_note">(
    "none",
  );
  const [adjDate, setAdjDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [adjReason, setAdjReason] = useState("");
  const [adjLines, setAdjLines] = useState(() =>
    items.map((item) => ({
      invoiceItemId: item.id,
      productId: item.productId,
      skuSnapshot: item.skuSnapshot,
      productNameSnapshot: item.productNameSnapshot,
      unitSnapshot: item.unitSnapshot,
      quantity: String(Number(item.quantity)),
      unitPrice: String(Number(item.unitPrice)),
      taxRateId: item.taxRateId,
      taxRatePercent: Number(item.taxRatePercent),
      include: true,
    })),
  );

  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  function runStatus(nextStatus: InvoiceStatus, reason?: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionInvoiceStatusAction({
        invoiceId: invoice.id,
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

  function handleReissue() {
    setFeedback(null);
    startTransition(async () => {
      const res = await reissueCancelledInvoiceAction(invoice.id);
      setFeedback(res);
      if (res.ok && res.data?.id) {
        router.push(`/invoices/${res.data.id}` as "/invoices");
        router.refresh();
      }
    });
  }

  function handleCreateAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (adjMode === "none") return;
    setFeedback(null);

    const selected = adjLines
      .filter((l) => l.include && Number(l.quantity) > 0)
      .map((l) => ({
        invoiceItemId: l.invoiceItemId,
        productId: l.productId,
        skuSnapshot: l.skuSnapshot,
        productNameSnapshot: l.productNameSnapshot,
        unitSnapshot: l.unitSnapshot,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice),
        taxRateId: l.taxRateId,
        taxRatePercent: l.taxRatePercent,
      }));

    if (selected.length === 0) {
      setFeedback({
        ok: false,
        error: "Include at least one line item with positive quantity.",
      });
      return;
    }

    startTransition(async () => {
      const res = await createAdjustmentNoteAction(adjMode, {
        invoiceId: invoice.id,
        issueDate: adjDate,
        reason: adjReason,
        initialStatus: "applied",
        items: selected,
      });
      setFeedback(res);
      if (res.ok) {
        setAdjMode("none");
        setAdjReason("");
        router.refresh();
      }
    });
  }

  function runNoteStatus(
    note: AdjustmentNoteRecord,
    nextStatus: "applied" | "cancelled",
  ) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionAdjustmentNoteStatusAction(note.noteType, {
        noteId: note.id,
        nextStatus,
        reason:
          nextStatus === "cancelled"
            ? "Cancelled from Invoice Detail"
            : undefined,
      });
      setFeedback(res);
      if (res.ok) router.refresh();
    });
  }

  const allAdjustments = [...creditNotes, ...debitNotes].sort((a, b) =>
    b.issueDate.localeCompare(a.issueDate),
  );

  async function handleCopyBillingMessage() {
    const bankSection =
      bankAccounts.length > 0
        ? [
            "Pembayaran dapat ditransfer ke rekening:",
            ...bankAccounts.map(
              (b) => `- ${b.bankName} ${b.accountNumber} a/n ${b.accountHolder}`,
            ),
            "",
          ]
        : [];
    const pph23Line =
      Number(invoice.pph23Amount ?? 0) > 0
        ? [
            `- Potongan PPh 23 (${Number(invoice.pph23RatePercent ?? 2)}%): - ${formatCurrency(invoice.pph23Amount ?? "0", invoice.currency)}`,
          ]
        : [];
    const lines = [
      `Yth. Tim Finance / AP ${invoice.customerName},`,
      "",
      "Berikut kami sampaikan berkas penagihan untuk transaksi berikut:",
      `- No. Invoice: ${invoice.invoiceNumber}`,
      `- No. PO Customer: ${invoice.externalPoNumber ?? invoice.poNumber}`,
      `- No. Surat Jalan: ${invoice.sjNumber ?? "-"}`,
      `- No. Faktur Pajak: ${activeTaxInvoices[0]?.taxInvoiceNumber ?? "-"}`,
      `- Total Tagihan (DPP + PPN): ${formatCurrency(invoice.grandTotal, invoice.currency)}`,
      ...pph23Line,
      `- Total Bersih Dibayar: ${formatCurrency(invoice.netInvoiceTotal, invoice.currency)}`,
      `- Jatuh Tempo: ${invoice.dueDate}`,
      "",
      ...bankSection,
      "Mohon konfirmasi apabila berkas penagihan telah diterima. Terima kasih.",
      ...(companyName ? ["", "Hormat kami,", companyName] : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedBillingMsg(true);
      setTimeout(() => setCopiedBillingMsg(false), 2000);
    } catch {
      // Clipboard API unavailable in non-secure context; silently ignore
    }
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
            Back to Invoices
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {invoice.invoiceNumber}
            </h1>
            <Badge variant={invoiceStatusBadgeVariant(invoice.effectiveStatus)}>
              {invoice.effectiveStatus}
            </Badge>
            {isLocked ? (
              <Badge variant="secondary">Immutable</Badge>
            ) : null}
            {invoice.isOverride ? (
              <Badge variant="warning">Validation Override</Badge>
            ) : null}
          </div>

          <p className="text-xs text-slate-500">
            {invoice.customerName} ({invoice.customerCode}) &middot; PO{" "}
            <Link
              href={`/purchase-orders/${invoice.purchaseOrderId}`}
              className="font-mono text-blue-600 hover:underline"
            >
              {invoice.poNumber}
            </Link>
            {invoice.deliveryOrderId && invoice.sjNumber ? (
              <>
                {" "}
                &middot; SJ{" "}
                <Link
                  href={`/deliveries/${invoice.deliveryOrderId}` as "/deliveries"}
                  className="font-mono text-blue-600 hover:underline"
                >
                  {invoice.sjNumber}
                </Link>
              </>
            ) : null}
            {invoice.bastId && invoice.bastNumber ? (
              <>
                {" "}
                &middot; BAST{" "}
                <Link
                  href={`/bast/${invoice.bastId}` as "/deliveries"}
                  className="font-mono text-blue-600 hover:underline"
                >
                  {invoice.bastNumber}
                </Link>
              </>
            ) : null}
            {invoice.proformaInvoiceId && invoice.proformaNumber ? (
              <>
                {" "}
                &middot; From{" "}
                <Link
                  href={
                    `/proforma-invoices/${invoice.proformaInvoiceId}` as "/invoices"
                  }
                  className="font-mono text-blue-600 hover:underline"
                >
                  {invoice.proformaNumber}
                </Link>
              </>
            ) : null}
            {invoice.reissuedFromInvoiceId &&
            invoice.reissuedFromInvoiceNumber ? (
              <>
                {" "}
                &middot; Reissue of{" "}
                <Link
                  href={
                    `/invoices/${invoice.reissuedFromInvoiceId}` as "/invoices"
                  }
                  className="font-mono text-blue-600 hover:underline"
                >
                  {invoice.reissuedFromInvoiceNumber}
                </Link>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/invoices/${invoice.id}/print` as "/invoices"}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Invoice
          </Link>

          {canManageInvoices && invoice.status === "draft" ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditing((v) => !v)}
              >
                <Edit3 className="h-4 w-4" />
                {editing ? "Close Editor" : "Edit Draft"}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => runStatus("issued")}
              >
                <CheckCircle2 className="h-4 w-4" />
                Issue Invoice
              </Button>
            </>
          ) : null}

          {canManageAdjustments && isFinalActive ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setAdjMode((m) =>
                    m === "credit_note" ? "none" : "credit_note",
                  )
                }
              >
                <FileMinus2 className="h-4 w-4" />
                Credit Note (-)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setAdjMode((m) =>
                    m === "debit_note" ? "none" : "debit_note",
                  )
                }
              >
                <FilePlus2 className="h-4 w-4" />
                Debit Note (+)
              </Button>
            </>
          ) : null}

          {canManageTaxInvoices && isFinalActive ? (
            <Link
              href={`/tax-invoices?invoiceId=${invoice.id}` as "/invoices"}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              <FileUp className="h-3.5 w-3.5" />
              Upload Faktur Pajak
            </Link>
          ) : null}

          {isFinalActive && Number(invoice.outstandingAmount) > 0 ? (
            <Link
              href={`/payments?invoiceId=${invoice.id}` as "/invoices"}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Record Payment
            </Link>
          ) : null}

          {canManageInvoices && invoice.status === "cancelled" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={handleReissue}
            >
              <RotateCcw className="h-4 w-4" />
              Reissue New Draft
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
              Cancel Invoice
            </Button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {mismatches.length > 0 ? (
        <div className="space-y-1.5">
          {mismatches.map((m, i) => (
            <Alert
              key={`${m.code}-${i}`}
              variant={m.severity === "critical" ? "destructive" : "warning"}
              className="text-xs"
            >
              <span className="font-semibold mr-1.5">[{m.code}]</span>
              {m.message}
            </Alert>
          ))}
        </div>
      ) : null}

      {invoice.isOverride ? (
        <Alert variant="warning" className="flex items-start gap-2.5 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">
              Authorized Invoice Override Logged
            </p>
            <p>Reason: {invoice.overrideReason ?? "Recorded in audit log."}</p>
          </div>
        </Alert>
      ) : null}

      {isLocked && invoice.status !== "cancelled" ? (
        <Alert variant="info" className="flex items-start gap-2.5 text-xs">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">
              Finalized Invoice Immutable ({invoice.status.toUpperCase()})
            </p>
            <p>
              Direct editing is disabled. Issue a Credit Note (-), Debit Note
              (+), or Cancel &amp; Reissue for official corrections.
            </p>
          </div>
        </Alert>
      ) : null}

      {invoice.cancellationReason ? (
        <Alert variant="destructive" className="text-xs">
          Cancelled: {invoice.cancellationReason}
        </Alert>
      ) : null}

      {cancelOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Cancel Invoice</CardTitle>
            <CardDescription>
              Blocked if confirmed Payments, active Faktur Pajak, or applied
              Credit/Debit Notes exist.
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

      {editing && invoice.status === "draft" && canManageInvoices ? (
        <InvoiceBuilder
          eligiblePos={[
            {
              id: invoice.purchaseOrderId,
              poNumber: invoice.poNumber,
              externalPoNumber: invoice.externalPoNumber,
              customerName: invoice.customerName,
              paymentTermsLabel: invoice.paymentTermsLabel,
              paymentTermsDays: invoice.paymentTermsDays,
              grandTotal: poGrandTotal,
              status: "partial",
            },
          ]}
          sjs={sjs}
          basts={basts}
          existingDraft={detail}
          initialAvailability={{
            poNumber: invoice.poNumber,
            poGrandTotal,
            paymentTermsLabel: invoice.paymentTermsLabel,
            paymentTermsDays: invoice.paymentTermsDays,
            requireDeliveryBeforeInvoice,
            allowOverInvoiceWithOverride,
            items: poAvailability,
            mismatches,
          }}
          canOverrideQty={canOverrideQty}
          canOverridePrice={canOverridePrice}
          onCancel={() => setEditing(false)}
          onSaved={() => setEditing(false)}
        />
      ) : null}

      {adjMode !== "none" && canManageAdjustments && isFinalActive ? (
        <Card className="border-slate-300 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">
              {adjMode === "credit_note"
                ? "Issue Credit Note (Reduction)"
                : "Issue Debit Note (Addition)"}
            </CardTitle>
            <CardDescription>
              {adjMode === "credit_note"
                ? "Reduces Net Collectible Total on this Invoice (returns, extra discount, quantity reduction)."
                : "Increases Net Collectible Total on this Invoice (additional charges, price/qty addition)."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateAdjustment} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Issue Date *</Label>
                  <Input
                    type="date"
                    required
                    value={adjDate}
                    onChange={(e) => setAdjDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label>Mandatory Adjustment Reason *</Label>
                  <Input
                    required
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="e.g. Damaged unit return / Additional installation fee"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Include</th>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2 text-right w-28">Qty</th>
                      <th className="px-3 py-2 text-right w-36">Unit Price</th>
                      <th className="px-3 py-2 text-right">Tax %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {adjLines.map((line, idx) => (
                      <tr key={line.invoiceItemId}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={line.include}
                            onChange={(e) =>
                              setAdjLines((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? { ...x, include: e.target.checked }
                                    : x,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-900">
                            {line.productNameSnapshot}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {line.skuSnapshot}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={line.quantity}
                            onChange={(e) =>
                              setAdjLines((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? { ...x, quantity: e.target.value }
                                    : x,
                                ),
                              )
                            }
                            className="h-8 text-right font-mono"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={line.unitPrice}
                            onChange={(e) =>
                              setAdjLines((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? { ...x, unitPrice: e.target.value }
                                    : x,
                                ),
                              )
                            }
                            className="h-8 text-right font-mono"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">
                          {line.taxRatePercent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAdjMode("none")}
                >
                  Close
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending
                    ? "Saving..."
                    : adjMode === "credit_note"
                      ? "Apply Credit Note"
                      : "Apply Debit Note"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Billing Recipient</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">
              {invoice.customerName}
            </p>
            <p>{detail.customerBillingAddress ?? detail.customerAddress ?? "—"}</p>
            {detail.customerNpwp ? <p>NPWP: {detail.customerNpwp}</p> : null}
            {invoice.customerContactName ? (
              <p>PIC: {invoice.customerContactName}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Terms &amp; Dates</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">Invoice Date:</span>{" "}
              {invoice.invoiceDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Due Date:</span>{" "}
              {invoice.dueDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Terms:</span>{" "}
              {invoice.paymentTermsLabel}
            </p>
            {invoice.notes ? (
              <p className="pt-1 text-slate-500">Notes: {invoice.notes}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Net Collectible Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Original Invoice</span>
              <MoneyDisplay
                amount={invoice.grandTotal}
                currency={invoice.currency}
              />
            </div>
            {Number(invoice.pph23Amount ?? 0) > 0 ? (
              <div className="flex justify-between text-rose-700">
                <span>
                  Potongan PPh 23 ({Number(invoice.pph23RatePercent ?? 2)}%)
                </span>
                <span className="font-mono">
                  -{" "}
                  <MoneyDisplay
                    amount={invoice.pph23Amount ?? "0"}
                    currency={invoice.currency}
                  />
                </span>
              </div>
            ) : null}
            <div className="flex justify-between text-amber-700">
              <span>Credit Notes (-)</span>
              <MoneyDisplay
                amount={invoice.creditNoteTotal}
                currency={invoice.currency}
              />
            </div>
            <div className="flex justify-between text-blue-700">
              <span>Debit Notes (+)</span>
              <MoneyDisplay
                amount={invoice.debitNoteTotal}
                currency={invoice.currency}
              />
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold text-slate-900">
              <span>Net Invoice Total</span>
              <MoneyDisplay
                amount={invoice.netInvoiceTotal}
                currency={invoice.currency}
              />
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>Confirmed Paid (-)</span>
              <MoneyDisplay
                amount={invoice.paidTotal}
                currency={invoice.currency}
              />
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1 text-sm font-bold text-slate-900">
              <span>Outstanding</span>
              <MoneyDisplay
                amount={invoice.outstandingAmount}
                currency={invoice.currency}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Kelengkapan Penagihan (Tukar Faktur)
              </CardTitle>
              <CardDescription>
                Checklist 4 dokumen utama penagihan B2B: PO, Surat Jalan TTD,
                Invoice, dan Faktur Pajak.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyBillingMessage}
              >
                {copiedBillingMsg ? (
                  <>
                    <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                    Tersalin!
                  </>
                ) : (
                  <>
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Salin Pesan Penagihan
                  </>
                )}
              </Button>
              <Badge variant={readyCount === 4 ? "success" : "secondary"}>
                {readyCount}/4 Lengkap
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">1. PO Customer</span>
                {hasPoReady ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-amber-500" />
                )}
              </div>
              <p className="mt-1 text-slate-500">
                {invoice.externalPoNumber
                  ? `Ext: ${invoice.externalPoNumber}`
                  : invoice.poNumber}
              </p>
              <div className="mt-2">
                {poDocs[0] ? (
                  <a
                    href={`/api/documents/${poDocs[0].id}/download?mode=preview`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    <Download className="h-3 w-3" />
                    Lihat File PO
                  </a>
                ) : (
                  <Link
                    href={`/purchase-orders/${invoice.purchaseOrderId}` as "/purchase-orders"}
                    className="font-medium text-slate-600 hover:underline"
                  >
                    Unggah di PO &rarr;
                  </Link>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  2. Surat Jalan TTD
                </span>
                {hasSjSignedReady ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-amber-500" />
                )}
              </div>
              <p className="mt-1 text-slate-500">
                {invoice.sjNumber ?? "Belum ditautkan ke SJ"}
              </p>
              <div className="mt-2">
                {deliveryReceiptDocs[0] ? (
                  <a
                    href={`/api/documents/${deliveryReceiptDocs[0].id}/download?mode=preview`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    <Download className="h-3 w-3" />
                    Lihat SJ TTD
                  </a>
                ) : (
                  <Link
                    href={
                      (invoice.deliveryOrderId
                        ? `/deliveries/${invoice.deliveryOrderId}`
                        : "/deliveries") as "/deliveries"
                    }
                    className="font-medium text-slate-600 hover:underline"
                  >
                    Unggah Bukti Terima &rarr;
                  </Link>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">3. Invoice</span>
                {isInvoiceIssued ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-amber-500" />
                )}
              </div>
              <p className="mt-1 text-slate-500">
                {isInvoiceIssued
                  ? requiresMeterai
                    ? "Terbit · Perlu Meterai Rp 10.000"
                    : "Terbit · Siap cetak"
                  : `Status: ${invoice.status}`}
              </p>
              <div className="mt-2">
                <Link
                  href={`/invoices/${invoice.id}/print` as "/invoices"}
                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                >
                  <Printer className="h-3 w-3" />
                  Cetak Invoice
                </Link>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  4. Faktur Pajak
                </span>
                {hasTaxReady ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-amber-500" />
                )}
              </div>
              <p className="mt-1 text-slate-500">
                {activeTaxInvoices[0]?.taxInvoiceNumber ?? "Belum ada NSFP"}
              </p>
              <div className="mt-2">
                {taxInvoiceWithPdf?.documentId ? (
                  <a
                    href={`/api/documents/${taxInvoiceWithPdf.documentId}/download?mode=preview`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    <Download className="h-3 w-3" />
                    Lihat e-Faktur PDF
                  </a>
                ) : (
                  <Link
                    href="/tax-invoices"
                    className="font-medium text-slate-600 hover:underline"
                  >
                    Kelola Faktur Pajak &rarr;
                  </Link>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Invoice Line Items ({items.length})
          </CardTitle>
          <CardDescription>
            Subtotal: <MoneyDisplay amount={invoice.subtotal} currency={invoice.currency} /> &middot; Discount:{" "}
            <MoneyDisplay amount={invoice.discountTotal} currency={invoice.currency} /> &middot; DPP:{" "}
            <MoneyDisplay amount={invoice.taxBase} currency={invoice.currency} /> &middot; Tax (PPN):{" "}
            <MoneyDisplay amount={invoice.taxTotal} currency={invoice.currency} />
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">SKU &amp; Description</th>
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
                      currency={invoice.currency}
                    />
                  </td>
                  <td className="py-2.5 pr-3 text-right text-slate-600">
                    <MoneyDisplay
                      amount={item.taxAmount}
                      currency={invoice.currency}
                    />
                  </td>
                  <td className="py-2.5 text-right font-semibold text-slate-900">
                    <MoneyDisplay
                      amount={item.lineTotal}
                      currency={invoice.currency}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {allAdjustments.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Applied Credit &amp; Debit Notes ({allAdjustments.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Note #</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Reason</th>
                  <th className="py-2 pr-3 text-right">Grand Total</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allAdjustments.map((n) => (
                  <tr key={`${n.noteType}-${n.id}`}>
                    <td className="py-2 pr-3">
                      <Badge
                        variant={n.noteType === "credit_note" ? "warning" : "info"}
                        className="mr-1.5"
                      >
                        {n.noteType === "credit_note" ? "CN -" : "DN +"}
                      </Badge>
                      <span className="font-mono font-semibold">
                        {n.noteNumber}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{n.issueDate}</td>
                    <td className="py-2 pr-3 text-slate-600">{n.reason}</td>
                    <td className="py-2 pr-3 text-right font-semibold">
                      <MoneyDisplay
                        amount={n.grandTotal}
                        currency={n.currency}
                      />
                    </td>
                    <td className="py-2 pr-3">
                      <Badge variant={adjustmentStatusBadgeVariant(n.status)}>
                        {n.status}
                      </Badge>
                    </td>
                    <td className="py-2 text-right">
                      <div className="inline-flex gap-1.5">
                        {canManageAdjustments &&
                        (n.status === "draft" || n.status === "issued") ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => runNoteStatus(n, "applied")}
                          >
                            Apply
                          </Button>
                        ) : null}
                        {n.status !== "cancelled" &&
                        (n.status === "draft"
                          ? canManageAdjustments
                          : canCancelFinal) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={isPending}
                            onClick={() => runNoteStatus(n, "cancelled")}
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
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">
              Linked Faktur Pajak ({taxInvoices.length})
            </CardTitle>
            <CardDescription>
              Tax Invoice scans (NSFP, DPP, PPN) uploaded and verified against
              this Invoice.
            </CardDescription>
          </div>
          {canManageTaxInvoices && isFinalActive ? (
            <Link
              href={`/tax-invoices?invoiceId=${invoice.id}` as "/invoices"}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileUp className="h-3.5 w-3.5" />
              Upload / Replace
            </Link>
          ) : null}
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {taxInvoices.length === 0 ? (
            <p className="text-xs text-slate-500">
              No Faktur Pajak uploaded for this Invoice yet.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Faktur Pajak #</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3 text-right">DPP</th>
                  <th className="py-2 pr-3 text-right">PPN</th>
                  <th className="py-2 pr-3">Check</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">File</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {taxInvoices.map((ti) => (
                  <tr key={ti.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-slate-900">
                      {ti.taxInvoiceNumber}
                    </td>
                    <td className="py-2 pr-3 text-slate-600">
                      {ti.taxInvoiceDate}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">
                      <MoneyDisplay amount={ti.dpp} currency={invoice.currency} />
                    </td>
                    <td className="py-2 pr-3 text-right font-mono font-semibold">
                      <MoneyDisplay amount={ti.ppn} currency={invoice.currency} />
                    </td>
                    <td className="py-2 pr-3">
                      {ti.mismatch.hasMismatch ? (
                        <Badge variant="destructive">DPP/PPN Mismatch</Badge>
                      ) : (
                        <Badge variant="success">Matched</Badge>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge variant={taxInvoiceStatusBadgeVariant(ti.status)}>
                        {ti.status}
                      </Badge>
                    </td>
                    <td className="py-2 text-right">
                      {ti.documentId ? (
                        <a
                          href={`/api/documents/${ti.documentId}/download`}
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {ti.document?.fileName ?? "Download"}
                        </a>
                      ) : (
                        "—"
                      )}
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

"use client";

import {
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  Receipt,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { transitionAdjustmentNoteStatusAction } from "@/actions/invoice.actions";
import {
  type EligiblePoForInvoice,
  type EligibleRefDoc,
  InvoiceBuilder,
} from "@/components/modules/invoices/invoice-builder";
import { ProformaBuilder } from "@/components/modules/invoices/proforma-builder";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  AdjustmentNoteRecord,
  AdjustmentNoteStatus,
  InvoiceRecord,
  InvoiceStatus,
  PoItemInvoiceAvailability,
  ProformaInvoiceRecord,
  ProformaStatus,
  TransactionMismatchAlert,
} from "@/types/domain";

export function invoiceStatusBadgeVariant(status: InvoiceStatus) {
  switch (status) {
    case "paid":
      return "success" as const;
    case "partially_paid":
    case "issued":
      return "info" as const;
    case "overdue":
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function proformaStatusBadgeVariant(status: ProformaStatus) {
  switch (status) {
    case "converted":
      return "success" as const;
    case "issued":
      return "info" as const;
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function adjustmentStatusBadgeVariant(status: AdjustmentNoteStatus) {
  switch (status) {
    case "applied":
      return "success" as const;
    case "issued":
      return "info" as const;
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function InvoicesWorkspace({
  invoices,
  proformas,
  adjustmentNotes,
  eligiblePos,
  sjs,
  basts,
  initialTab,
  initialPoId,
  initialSjId,
  initialBastId,
  initialAvailability,
  canManageInvoices,
  canManageAdjustments,
  canOverrideQty,
  canOverridePrice,
  canCancelFinal,
}: {
  invoices: InvoiceRecord[];
  proformas: ProformaInvoiceRecord[];
  adjustmentNotes: AdjustmentNoteRecord[];
  eligiblePos: EligiblePoForInvoice[];
  sjs: EligibleRefDoc[];
  basts: EligibleRefDoc[];
  initialTab: "invoices" | "proformas" | "adjustments";
  initialPoId?: string;
  initialSjId?: string;
  initialBastId?: string;
  initialAvailability?: {
    poNumber: string;
    poGrandTotal: string;
    paymentTermsLabel: string;
    paymentTermsDays: number;
    requireDeliveryBeforeInvoice: boolean;
    allowOverInvoiceWithOverride: boolean;
    items: PoItemInvoiceAvailability[];
    mismatches: TransactionMismatchAlert[];
  } | null;
  canManageInvoices: boolean;
  canManageAdjustments: boolean;
  canOverrideQty: boolean;
  canOverridePrice: boolean;
  canCancelFinal: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"invoices" | "proformas" | "adjustments">(
    initialTab,
  );
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showInvoiceBuilder, setShowInvoiceBuilder] = useState(() =>
    Boolean(
      canManageInvoices &&
        initialTab === "invoices" &&
        (initialPoId || initialSjId || initialBastId),
    ),
  );
  const [showProformaBuilder, setShowProformaBuilder] = useState(() =>
    Boolean(canManageInvoices && initialTab === "proformas" && initialPoId),
  );
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const kpis = useMemo(() => {
    let totalNet = 0;
    let totalOutstanding = 0;
    let overdueCount = 0;
    let overrideCount = 0;
    for (const inv of invoices) {
      if (inv.effectiveStatus !== "draft" && inv.effectiveStatus !== "cancelled") {
        totalNet += Number(inv.netInvoiceTotal);
        totalOutstanding += Number(inv.outstandingAmount);
      }
      if (inv.effectiveStatus === "overdue") overdueCount += 1;
      if (inv.isOverride) overrideCount += 1;
    }
    return { totalNet, totalOutstanding, overdueCount, overrideCount };
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((i) => {
      if (statusFilter !== "all" && i.effectiveStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.poNumber.toLowerCase().includes(q) ||
        (i.externalPoNumber ?? "").toLowerCase().includes(q) ||
        i.customerName.toLowerCase().includes(q)
      );
    });
  }, [invoices, search, statusFilter]);

  const filteredProformas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return proformas.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.proformaNumber.toLowerCase().includes(q) ||
        p.poNumber.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q)
      );
    });
  }, [proformas, search, statusFilter]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return adjustmentNotes.filter((n) => {
      if (statusFilter !== "all" && n.status !== statusFilter) return false;
      if (!q) return true;
      return (
        n.noteNumber.toLowerCase().includes(q) ||
        n.invoiceNumber.toLowerCase().includes(q) ||
        n.poNumber.toLowerCase().includes(q) ||
        n.customerName.toLowerCase().includes(q)
      );
    });
  }, [adjustmentNotes, search, statusFilter]);

  function handleAdjustmentTransition(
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
            ? "Cancelled from Billing Adjustment Ledger"
            : undefined,
      });
      setFeedback(res);
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <Link
          href="/invoices"
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
        >
          Invoices &amp; Proforma
        </Link>
        <Link
          href={"/tax-invoices" as "/invoices"}
          className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
        >
          Faktur Pajak (Tax Invoices)
        </Link>
      </div>

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Invoicing, Proforma &amp; Adjustments
          </h1>
          <p className="text-sm text-slate-500">
            Bill verified deliveries or authorized overrides with PO snapshot
            pricing, Credit Notes (CN), and Debit Notes (DN).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {tab === "invoices" && canManageInvoices ? (
            <Button
              type="button"
              onClick={() => setShowInvoiceBuilder((v) => !v)}
            >
              <Plus className="h-4 w-4" />
              {showInvoiceBuilder ? "Hide Builder" : "New Invoice"}
            </Button>
          ) : null}
          {tab === "proformas" && canManageInvoices ? (
            <Button
              type="button"
              onClick={() => setShowProformaBuilder((v) => !v)}
            >
              <Plus className="h-4 w-4" />
              {showProformaBuilder ? "Hide Builder" : "New Proforma"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Active Net Billed
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-bold text-slate-900">
            <MoneyDisplay amount={kpis.totalNet.toFixed(2)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Outstanding Balance
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-bold text-blue-700">
            <MoneyDisplay amount={kpis.totalOutstanding.toFixed(2)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Overdue Invoices
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-red-700">
            {kpis.overdueCount}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Override Flagged
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-amber-700">
            {kpis.overrideCount}
          </CardContent>
        </Card>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={tab === "invoices" ? "default" : "outline"}
          onClick={() => {
            setTab("invoices");
            setStatusFilter("all");
          }}
        >
          <Receipt className="h-4 w-4" />
          Invoices ({invoices.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "proformas" ? "default" : "outline"}
          onClick={() => {
            setTab("proformas");
            setStatusFilter("all");
          }}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Proforma ({proformas.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "adjustments" ? "default" : "outline"}
          onClick={() => {
            setTab("adjustments");
            setStatusFilter("all");
          }}
        >
          <FileText className="h-4 w-4" />
          Credit &amp; Debit Notes ({adjustmentNotes.length})
        </Button>
      </div>

      {tab === "invoices" && showInvoiceBuilder && canManageInvoices ? (
        <InvoiceBuilder
          eligiblePos={eligiblePos}
          sjs={sjs}
          basts={basts}
          initialPoId={initialPoId}
          initialSjId={initialSjId}
          initialBastId={initialBastId}
          initialAvailability={initialAvailability}
          canOverrideQty={canOverrideQty}
          canOverridePrice={canOverridePrice}
          onCancel={() => setShowInvoiceBuilder(false)}
        />
      ) : null}

      {tab === "proformas" && showProformaBuilder && canManageInvoices ? (
        <ProformaBuilder
          eligiblePos={eligiblePos}
          initialPoId={initialPoId}
          initialItems={initialAvailability?.items}
          onCancel={() => setShowProformaBuilder(false)}
        />
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">
            {tab === "invoices"
              ? `Invoice Ledger (${filteredInvoices.length})`
              : tab === "proformas"
                ? `Proforma Invoices (${filteredProformas.length})`
                : `Credit & Debit Notes (${filteredNotes.length})`}
          </CardTitle>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search #, PO, customer..."
                className="pl-8"
              />
            </div>

            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-44"
            >
              <option value="all">All Statuses</option>
              {tab === "invoices" ? (
                <>
                  <option value="draft">Draft</option>
                  <option value="issued">Issued</option>
                  <option value="partially_paid">Partially Paid</option>
                  <option value="paid">Paid</option>
                  <option value="overdue">Overdue</option>
                  <option value="cancelled">Cancelled</option>
                </>
              ) : tab === "proformas" ? (
                <>
                  <option value="draft">Draft</option>
                  <option value="issued">Issued</option>
                  <option value="converted">Converted</option>
                  <option value="cancelled">Cancelled</option>
                </>
              ) : (
                <>
                  <option value="draft">Draft</option>
                  <option value="issued">Issued</option>
                  <option value="applied">Applied</option>
                  <option value="cancelled">Cancelled</option>
                </>
              )}
            </Select>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          {tab === "invoices" ? (
            filteredInvoices.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No invoices match the current filter.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Invoice #</th>
                    <th className="py-2 pr-3">Date / Due</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">PO Ref</th>
                    <th className="py-2 pr-3 text-right">Net Total</th>
                    <th className="py-2 pr-3 text-right">Outstanding</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/invoices/${inv.id}` as "/invoices"}
                            className="font-mono font-semibold text-blue-600 hover:underline"
                          >
                            {inv.invoiceNumber}
                          </Link>
                          {inv.isOverride ? (
                            <span title={inv.overrideReason ?? "Override"}>
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        <p>{inv.invoiceDate}</p>
                        <p className="text-[11px] text-slate-400">
                          Due: {inv.dueDate}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">
                        {inv.customerName}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-700">
                        {inv.poNumber}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                        <MoneyDisplay
                          amount={inv.netInvoiceTotal}
                          currency={inv.currency}
                        />
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-slate-700">
                        <MoneyDisplay
                          amount={inv.outstandingAmount}
                          currency={inv.currency}
                        />
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          variant={invoiceStatusBadgeVariant(
                            inv.effectiveStatus,
                          )}
                        >
                          {inv.effectiveStatus}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/invoices/${inv.id}` as "/invoices"}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Detail
                          </Link>
                          <Link
                            href={`/invoices/${inv.id}/print` as "/invoices"}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="h-3 w-3" />
                            Print
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : tab === "proformas" ? (
            filteredProformas.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No Proforma Invoices recorded.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Proforma #</th>
                    <th className="py-2 pr-3">Issue Date</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">PO Ref</th>
                    <th className="py-2 pr-3 text-right">Grand Total</th>
                    <th className="py-2 pr-3">Converted Invoice</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProformas.map((pi) => (
                    <tr key={pi.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <Link
                          href={
                            `/proforma-invoices/${pi.id}` as "/invoices"
                          }
                          className="font-mono font-semibold text-blue-600 hover:underline"
                        >
                          {pi.proformaNumber}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {pi.issueDate}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">
                        {pi.customerName}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-700">
                        {pi.poNumber}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold">
                        <MoneyDisplay
                          amount={pi.grandTotal}
                          currency={pi.currency}
                        />
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-600">
                        {pi.convertedInvoiceId && pi.convertedInvoiceNumber ? (
                          <Link
                            href={
                              `/invoices/${pi.convertedInvoiceId}` as "/invoices"
                            }
                            className="text-blue-600 hover:underline"
                          >
                            {pi.convertedInvoiceNumber}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={proformaStatusBadgeVariant(pi.status)}>
                          {pi.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <Link
                          href={
                            `/proforma-invoices/${pi.id}` as "/invoices"
                          }
                          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Detail
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : filteredNotes.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No Credit Notes or Debit Notes recorded yet. Create them from any
              finalized Invoice detail page.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Type / #</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Invoice / PO</th>
                  <th className="py-2 pr-3">Customer &amp; Reason</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredNotes.map((note) => (
                  <tr key={`${note.noteType}-${note.id}`}>
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={
                          note.noteType === "credit_note"
                            ? "warning"
                            : "info"
                        }
                        className="mb-1 mr-1"
                      >
                        {note.noteType === "credit_note" ? "CN (-)" : "DN (+)"}
                      </Badge>
                      <span className="font-mono font-semibold text-slate-900">
                        {note.noteNumber}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {note.issueDate}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">
                      <Link
                        href={`/invoices/${note.invoiceId}` as "/invoices"}
                        className="text-blue-600 hover:underline"
                      >
                        {note.invoiceNumber}
                      </Link>
                      <p className="text-[11px] text-slate-400">
                        {note.poNumber}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">
                        {note.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {note.reason}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold">
                      <MoneyDisplay
                        amount={note.grandTotal}
                        currency={note.currency}
                      />
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={adjustmentStatusBadgeVariant(note.status)}>
                        {note.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        {canManageAdjustments &&
                        (note.status === "draft" || note.status === "issued") ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() =>
                              handleAdjustmentTransition(note, "applied")
                            }
                          >
                            Apply
                          </Button>
                        ) : null}
                        {note.status !== "cancelled" &&
                        (note.status === "draft"
                          ? canManageAdjustments
                          : canCancelFinal) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={isPending}
                            onClick={() =>
                              handleAdjustmentTransition(note, "cancelled")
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

"use client";

import {
  AlertTriangle,
  Download,
  FileCheck2,
  Plus,
  Search,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { cancelTaxInvoiceAction } from "@/actions/tax-invoice.actions";
import {
  type EligibleInvoiceForTax,
  TaxInvoiceUploader,
} from "@/components/modules/tax-invoices/tax-invoice-uploader";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors/action-result";
import type { TaxInvoiceRecord, TaxInvoiceStatus } from "@/types/domain";

export function taxInvoiceStatusBadgeVariant(status: TaxInvoiceStatus) {
  switch (status) {
    case "active":
      return "success" as const;
    case "replaced":
      return "warning" as const;
    case "cancelled":
      return "destructive" as const;
  }
}

export function TaxInvoicesList({
  taxInvoices,
  eligibleInvoices,
  initialInvoiceId,
  canManage,
}: {
  taxInvoices: TaxInvoiceRecord[];
  eligibleInvoices: EligibleInvoiceForTax[];
  initialInvoiceId?: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showUploader, setShowUploader] = useState(() =>
    Boolean(canManage && initialInvoiceId),
  );
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return taxInvoices.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.taxInvoiceNumber.toLowerCase().includes(q) ||
        t.invoiceNumber.toLowerCase().includes(q) ||
        t.poNumber.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q)
      );
    });
  }, [taxInvoices, search, statusFilter]);

  const counts = useMemo(() => {
    let active = 0;
    let mismatches = 0;
    let totalPpn = 0;
    for (const t of taxInvoices) {
      if (t.status === "active") {
        active += 1;
        totalPpn += Number(t.ppn);
        if (t.mismatch.hasMismatch) mismatches += 1;
      }
    }
    return { active, mismatches, totalPpn };
  }, [taxInvoices]);

  function handleCancel(taxInvoiceId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await cancelTaxInvoiceAction({
        taxInvoiceId,
        reason: cancelReason,
      });
      setFeedback(res);
      if (res.ok) {
        setCancelTargetId(null);
        setCancelReason("");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <Link
          href="/invoices"
          className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
        >
          Invoices &amp; Proforma
        </Link>
        <Link
          href={"/tax-invoices" as "/invoices"}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
        >
          Faktur Pajak (Tax Invoices)
        </Link>
      </div>

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Faktur Pajak Archive
          </h1>
          <p className="text-sm text-slate-500">
            Upload e-Faktur PDF scans linked to commercial Invoices with
            automated DPP / PPN mismatch detection.
          </p>
        </div>

        {canManage ? (
          <Button
            type="button"
            onClick={() => setShowUploader((v) => !v)}
          >
            <Plus className="h-4 w-4" />
            {showUploader ? "Hide Uploader" : "Upload Faktur Pajak"}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Active Faktur Pajak
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-emerald-700">
            {counts.active}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Active PPN Recorded
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-bold text-slate-900">
            <MoneyDisplay amount={counts.totalPpn.toFixed(2)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              DPP / PPN Mismatch Flags
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-amber-700">
            {counts.mismatches}
          </CardContent>
        </Card>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {showUploader && canManage ? (
        <TaxInvoiceUploader
          eligibleInvoices={eligibleInvoices}
          initialInvoiceId={initialInvoiceId}
          onSuccess={() => setShowUploader(false)}
          onCancel={() => setShowUploader(false)}
        />
      ) : null}

      {cancelTargetId ? (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle className="text-sm">Void / Cancel Faktur Pajak</CardTitle>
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
              onClick={() => handleCancel(cancelTargetId)}
            >
              Confirm Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCancelTargetId(null);
                setCancelReason("");
              }}
            >
              Close
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileCheck2 className="h-4 w-4 text-slate-500" />
            Registered Faktur Pajak ({filtered.length})
          </CardTitle>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search NSFP, Invoice, PO, customer..."
                className="pl-8"
              />
            </div>

            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-40"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="replaced">Replaced</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No Faktur Pajak records match the current filter.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Faktur Pajak #</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Invoice / PO</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3 text-right">DPP</th>
                  <th className="py-2 pr-3 text-right">PPN</th>
                  <th className="py-2 pr-3">Validation</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">File / Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                      {t.taxInvoiceNumber}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {t.taxInvoiceDate}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">
                      <Link
                        href={`/invoices/${t.invoiceId}` as "/invoices"}
                        className="text-blue-600 hover:underline"
                      >
                        {t.invoiceNumber}
                      </Link>
                      <p className="text-[11px] text-slate-400">{t.poNumber}</p>
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">
                        {t.customerName}
                      </p>
                      {t.customerNpwp ? (
                        <p className="font-mono text-[11px] text-slate-400">
                          {t.customerNpwp}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      <MoneyDisplay amount={t.dpp} />
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold">
                      <MoneyDisplay amount={t.ppn} />
                    </td>
                    <td className="py-2.5 pr-3">
                      {t.mismatch.hasMismatch ? (
                        <span
                          title={t.mismatch.message ?? "DPP/PPN mismatch"}
                          className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          Mismatch
                        </span>
                      ) : (
                        <Badge variant="success">Matched</Badge>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={taxInvoiceStatusBadgeVariant(t.status)}>
                        {t.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {t.documentId ? (
                          <a
                            href={`/api/documents/${t.documentId}/download`}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-blue-600 hover:bg-slate-100"
                          >
                            <Download className="h-3 w-3" />
                            PDF
                          </a>
                        ) : null}
                        {canManage && t.status !== "cancelled" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => setCancelTargetId(t.id)}
                          >
                            <XCircle className="h-3.5 w-3.5" />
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

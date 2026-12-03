"use client";

import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  Plus,
  Printer,
  Search,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  transitionDeliveryReceiptStatusAction,
  uploadDeliveryReceiptDocumentAction,
} from "@/actions/bast.actions";
import {
  BastBuilder,
  type EligibleServicePoForBast,
  type EligibleSjForBast,
} from "@/components/modules/bast/bast-builder";
import {
  DeliveryReceiptBuilder,
  type PoSummaryOption,
  type SjSummaryOption,
} from "@/components/modules/bast/delivery-receipt-builder";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  BastItemAvailability,
  BastRecord,
  BastStatus,
  DeliveryReceiptRecord,
  DeliveryReceiptStatus,
} from "@/types/domain";

export function bastStatusBadgeVariant(status: BastStatus) {
  switch (status) {
    case "completed":
    case "signed":
      return "success" as const;
    case "issued":
      return "info" as const;
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function drStatusBadgeVariant(status: DeliveryReceiptStatus) {
  switch (status) {
    case "confirmed":
      return "success" as const;
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function BastWorkspace({
  basts,
  deliveryReceipts,
  eligibleSjsForBast,
  eligibleServicePos,
  poOptions,
  sjOptions,
  initialTab,
  initialSjId,
  initialPoId,
  initialReceiptPoId,
  initialReceiptSjId,
  initialReceiptBastId,
  initialBastMode,
  initialBastAvailability,
  defaultIssuerName,
  canManageBast,
  canManageReceipts,
  canCancelFinal,
}: {
  basts: BastRecord[];
  deliveryReceipts: DeliveryReceiptRecord[];
  eligibleSjsForBast: EligibleSjForBast[];
  eligibleServicePos: EligibleServicePoForBast[];
  poOptions: PoSummaryOption[];
  sjOptions: SjSummaryOption[];
  initialTab: "bast" | "receipts";
  initialSjId?: string;
  initialPoId?: string;
  initialReceiptPoId?: string;
  initialReceiptSjId?: string;
  initialReceiptBastId?: string;
  initialBastMode: "surat_jalan" | "service_po";
  initialBastAvailability: BastItemAvailability[] | null;
  defaultIssuerName: string;
  canManageBast: boolean;
  canManageReceipts: boolean;
  canCancelFinal: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"bast" | "receipts">(initialTab);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showBastBuilder, setShowBastBuilder] = useState(() =>
    Boolean(
      canManageBast &&
        initialTab === "bast" &&
        (initialSjId || initialPoId),
    ),
  );
  const [showReceiptBuilder, setShowReceiptBuilder] = useState(() =>
    Boolean(
      canManageReceipts &&
        initialTab === "receipts" &&
        (initialReceiptPoId || initialReceiptSjId || initialReceiptBastId),
    ),
  );
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const filteredBasts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return basts.filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.bastNumber.toLowerCase().includes(q) ||
        b.poNumber.toLowerCase().includes(q) ||
        (b.sjNumber ?? "").toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.receiverName.toLowerCase().includes(q)
      );
    });
  }, [basts, search, statusFilter]);

  const filteredReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deliveryReceipts.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.receiptNumber.toLowerCase().includes(q) ||
        r.poNumber.toLowerCase().includes(q) ||
        (r.sjNumber ?? "").toLowerCase().includes(q) ||
        (r.bastNumber ?? "").toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.receiverName.toLowerCase().includes(q)
      );
    });
  }, [deliveryReceipts, search, statusFilter]);

  function handleUploadReceiptDoc(
    receiptId: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    setFeedback(null);
    startTransition(async () => {
      const res = await uploadDeliveryReceiptDocumentAction(receiptId, fd);
      setFeedback(res);
      if (res.ok) router.refresh();
    });
  }

  function handleTransitionReceipt(
    receiptId: string,
    nextStatus: "confirmed" | "cancelled",
  ) {
    setFeedback(null);
    startTransition(async () => {
      const reason =
        nextStatus === "cancelled"
          ? "Cancelled from Delivery Receipt register"
          : undefined;
      const res = await transitionDeliveryReceiptStatusAction({
        deliveryReceiptId: receiptId,
        nextStatus,
        reason,
      });
      setFeedback(res);
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <Link
          href="/deliveries"
          className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
        >
          Surat Jalan (Deliveries)
        </Link>
        <Link
          href={"/bast" as "/deliveries"}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
        >
          BAST &amp; Tanda Terima
        </Link>
      </div>

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            BAST &amp; Delivery Receipts
          </h1>
          <p className="text-sm text-slate-500">
            Manage Berita Acara Serah Terima (anchored to Surat Jalan or service
            POs) and Goods/Document Tanda Terima receipts.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {tab === "bast" && canManageBast ? (
            <Button
              type="button"
              onClick={() => setShowBastBuilder((v) => !v)}
            >
              <Plus className="h-4 w-4" />
              {showBastBuilder ? "Hide BAST Builder" : "New BAST"}
            </Button>
          ) : null}
          {tab === "receipts" && canManageReceipts ? (
            <Button
              type="button"
              onClick={() => setShowReceiptBuilder((v) => !v)}
            >
              <Plus className="h-4 w-4" />
              {showReceiptBuilder ? "Hide Receipt Form" : "New Tanda Terima"}
            </Button>
          ) : null}
        </div>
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
          variant={tab === "bast" ? "default" : "outline"}
          onClick={() => {
            setTab("bast");
            setStatusFilter("all");
          }}
        >
          <ClipboardCheck className="h-4 w-4" />
          BAST ({basts.length})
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
          <FileCheck2 className="h-4 w-4" />
          Tanda Terima ({deliveryReceipts.length})
        </Button>
      </div>

      {tab === "bast" && showBastBuilder && canManageBast ? (
        <BastBuilder
          eligibleSjs={eligibleSjsForBast}
          eligibleServicePos={eligibleServicePos}
          initialMode={initialBastMode}
          initialSjId={initialSjId}
          initialPoId={initialPoId}
          initialAvailability={initialBastAvailability}
          defaultIssuerName={defaultIssuerName}
          onCancel={() => setShowBastBuilder(false)}
        />
      ) : null}

      {tab === "receipts" && showReceiptBuilder && canManageReceipts ? (
        <DeliveryReceiptBuilder
          pos={poOptions}
          sjs={sjOptions}
          basts={basts}
          initialPoId={initialReceiptPoId}
          initialSjId={initialReceiptSjId}
          initialBastId={initialReceiptBastId}
          onSuccess={() => setShowReceiptBuilder(false)}
          onCancel={() => setShowReceiptBuilder(false)}
        />
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">
            {tab === "bast"
              ? `BAST Register (${filteredBasts.length})`
              : `Tanda Terima Register (${filteredReceipts.length})`}
          </CardTitle>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search number, PO, SJ, receiver..."
                className="pl-8"
              />
            </div>

            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-40"
            >
              <option value="all">All Statuses</option>
              {tab === "bast" ? (
                <>
                  <option value="draft">Draft</option>
                  <option value="issued">Issued</option>
                  <option value="signed">Signed</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </>
              ) : (
                <>
                  <option value="draft">Draft</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="cancelled">Cancelled</option>
                </>
              )}
            </Select>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          {tab === "bast" ? (
            filteredBasts.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No BAST records match the current filter.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">BAST #</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Source (PO / SJ)</th>
                    <th className="py-2 pr-3">Receiver</th>
                    <th className="py-2 pr-3">Proof</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBasts.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <Link
                          href={`/bast/${b.id}` as "/deliveries"}
                          className="font-mono font-semibold text-blue-600 hover:underline"
                        >
                          {b.bastNumber}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {b.bastDate}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">
                        {b.customerName}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-700">
                        <p>{b.poNumber}</p>
                        <p className="text-[11px] text-slate-500">
                          {b.sjNumber ?? "Direct Service BAST"}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        <p>{b.receiverName}</p>
                        {b.receiverPosition ? (
                          <p className="text-[11px] text-slate-400">
                            {b.receiverPosition}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        {b.signatureDocumentId || b.attachmentDocumentId ? (
                          <Badge variant="success">Attached</Badge>
                        ) : (
                          <Badge variant="secondary">Pending Proof</Badge>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={bastStatusBadgeVariant(b.status)}>
                          {b.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/bast/${b.id}` as "/deliveries"}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Detail
                          </Link>
                          <Link
                            href={`/bast/${b.id}/print` as "/deliveries"}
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
          ) : filteredReceipts.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No Delivery Receipts recorded yet.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Receipt #</th>
                  <th className="py-2 pr-3">Kind</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Linked Refs</th>
                  <th className="py-2 pr-3">Receiver</th>
                  <th className="py-2 pr-3">Evidence</th>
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
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={r.receiptKind === "goods" ? "info" : "secondary"}
                      >
                        {r.receiptKind === "goods" ? "Goods" : "Document"}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {r.receivedDate}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {r.customerName}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">
                      <p>{r.poNumber}</p>
                      {r.sjNumber ? <p>SJ: {r.sjNumber}</p> : null}
                      {r.bastNumber ? <p>BAST: {r.bastNumber}</p> : null}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      <p>{r.receiverName}</p>
                      {r.receiverPosition ? (
                        <p className="text-[11px] text-slate-400">
                          {r.receiverPosition}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.documentId ? (
                          <a
                            href={`/api/documents/${r.documentId}/download`}
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                          >
                            <Download className="h-3 w-3" />
                            {r.document?.fileName ?? "Download"}
                          </a>
                        ) : null}
                        {canManageReceipts && r.status !== "cancelled" ? (
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100">
                            <Upload className="h-3 w-3" />
                            <span>{r.documentId ? "Replace" : "Upload"}</span>
                            <input
                              type="file"
                              accept=".pdf,image/png,image/jpeg,image/webp"
                              className="hidden"
                              disabled={isPending}
                              onChange={(e) => handleUploadReceiptDoc(r.id, e)}
                            />
                          </label>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={drStatusBadgeVariant(r.status)}>
                        {r.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canManageReceipts && r.status === "draft" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() =>
                              handleTransitionReceipt(r.id, "confirmed")
                            }
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Confirm
                          </Button>
                        ) : null}
                        {r.status !== "cancelled" &&
                        (r.status === "draft"
                          ? canManageReceipts
                          : canCancelFinal) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={isPending}
                            onClick={() =>
                              handleTransitionReceipt(r.id, "cancelled")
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

"use client";

import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit3,
  FileCheck2,
  Lock,
  Printer,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  transitionBastStatusAction,
  updateBastMetadataAction,
  uploadBastDocumentAction,
} from "@/actions/bast.actions";
import {
  bastStatusBadgeVariant,
  drStatusBadgeVariant,
} from "@/components/modules/bast/bast-workspace";
import { SignaturePad } from "@/components/modules/bast/signature-pad";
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
import type { ActionResult } from "@/lib/errors/action-result";
import type { BastDetailData, BastStatus } from "@/types/domain";

export function BastDetailView({
  detail,
  canManage,
  canCancelFinal,
  showPricing,
}: {
  detail: BastDetailData;
  canManage: boolean;
  canCancelFinal: boolean;
  showPricing: boolean;
}) {
  const router = useRouter();
  const {
    bast,
    items,
    signatureDocument,
    attachmentDocument,
    attachments,
    linkedDeliveryReceipts,
  } = detail;

  const isLocked =
    bast.status === "signed" ||
    bast.status === "completed" ||
    bast.status === "cancelled";

  const canCancelHere =
    (bast.status === "draft" && canManage) ||
    (bast.status === "issued" && canCancelFinal);

  const [editing, setEditing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const [metaForm, setMetaForm] = useState({
    bastDate: bast.bastDate,
    handoverLocation: bast.handoverLocation ?? "",
    receiverName: bast.receiverName,
    receiverPosition: bast.receiverPosition ?? "",
    receiverPhone: bast.receiverPhone ?? "",
    issuerName: bast.issuerName ?? "",
    issuerPosition: bast.issuerPosition ?? "",
    notes: bast.notes ?? "",
  });

  function runStatus(nextStatus: BastStatus, reason?: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await transitionBastStatusAction({
        bastId: bast.id,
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

  function handleSaveMetadata(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await updateBastMetadataAction({
        bastId: bast.id,
        ...metaForm,
      });
      setFeedback(res);
      if (res.ok) {
        setEditing(false);
        router.refresh();
      }
    });
  }

  function uploadProofFile(
    kind: "signature" | "attachment",
    file: File,
    notes?: string,
  ) {
    const fd = new FormData();
    fd.append("file", file);
    if (notes) fd.append("notes", notes);
    setFeedback(null);
    startTransition(async () => {
      const res = await uploadBastDocumentAction(bast.id, kind, fd);
      setFeedback(res);
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <Link
            href={"/bast" as "/deliveries"}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to BAST &amp; Tanda Terima
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">
              {bast.bastNumber}
            </h1>
            <Badge variant={bastStatusBadgeVariant(bast.status)}>
              {bast.status}
            </Badge>
            {isLocked ? (
              <Badge variant="secondary">Immutable ({bast.status})</Badge>
            ) : null}
          </div>

          <p className="text-xs text-slate-500">
            {bast.customerName} ({bast.customerCode}) &middot; PO{" "}
            {showPricing ? (
              <Link
                href={`/purchase-orders/${bast.purchaseOrderId}`}
                className="font-mono text-blue-600 hover:underline"
              >
                {bast.poNumber}
              </Link>
            ) : (
              <span className="font-mono">{bast.poNumber}</span>
            )}
            {bast.deliveryOrderId && bast.sjNumber ? (
              <>
                {" "}
                &middot; SJ{" "}
                <Link
                  href={`/deliveries/${bast.deliveryOrderId}` as "/deliveries"}
                  className="font-mono text-blue-600 hover:underline"
                >
                  {bast.sjNumber}
                </Link>
              </>
            ) : (
              " · Direct Service Handover"
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/bast/${bast.id}/print` as "/deliveries"}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print BAST
          </Link>

          <Link
            href={`/bast?tab=receipts&receiptBastId=${bast.id}` as "/deliveries"}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Record Tanda Terima
          </Link>

          {showPricing &&
          bast.status !== "draft" &&
          bast.status !== "cancelled" ? (
            <Link
              href={`/invoices?bastId=${bast.id}` as "/invoices"}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Create Invoice
            </Link>
          ) : null}

          {canManage && !isLocked ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setEditing((v) => !v)}
            >
              <Edit3 className="h-4 w-4" />
              {editing ? "Close Editor" : "Edit Handover Info"}
            </Button>
          ) : null}

          {canManage && bast.status === "draft" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("issued")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Issue BAST
            </Button>
          ) : null}

          {canManage && bast.status === "issued" ? (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() => runStatus("signed")}
            >
              <ShieldCheck className="h-4 w-4" />
              Mark Signed &amp; Lock
            </Button>
          ) : null}

          {canManage && bast.status === "signed" ? (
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
              Cancel BAST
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
              BAST Document Locked ({bast.status.toUpperCase()})
            </p>
            <p className="mt-0.5">
              Signed, completed, and cancelled BAST records are immutable per
              Business Rule 5.2.
              {bast.cancellationReason
                ? ` Cancellation reason: ${bast.cancellationReason}`
                : ""}
            </p>
          </div>
        </Alert>
      ) : null}

      {cancelOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Cancel BAST</CardTitle>
            <CardDescription>
              Blocked automatically if active Delivery Receipts reference this
              BAST.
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

      {editing && !isLocked && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Edit Handover Details</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveMetadata} className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Handover Date</Label>
                <Input
                  type="date"
                  required
                  value={metaForm.bastDate}
                  onChange={(e) =>
                    setMetaForm((p) => ({ ...p, bastDate: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Receiver Name *</Label>
                <Input
                  required
                  value={metaForm.receiverName}
                  onChange={(e) =>
                    setMetaForm((p) => ({ ...p, receiverName: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Receiver Position</Label>
                <Input
                  value={metaForm.receiverPosition}
                  onChange={(e) =>
                    setMetaForm((p) => ({
                      ...p,
                      receiverPosition: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Receiver Phone</Label>
                <Input
                  value={metaForm.receiverPhone}
                  onChange={(e) =>
                    setMetaForm((p) => ({ ...p, receiverPhone: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Handed Over By</Label>
                <Input
                  value={metaForm.issuerName}
                  onChange={(e) =>
                    setMetaForm((p) => ({ ...p, issuerName: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Issuer Position</Label>
                <Input
                  value={metaForm.issuerPosition}
                  onChange={(e) =>
                    setMetaForm((p) => ({ ...p, issuerPosition: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label>Handover Location</Label>
                <Input
                  value={metaForm.handoverLocation}
                  onChange={(e) =>
                    setMetaForm((p) => ({
                      ...p,
                      handoverLocation: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Notes</Label>
                <Input
                  value={metaForm.notes}
                  onChange={(e) =>
                    setMetaForm((p) => ({ ...p, notes: e.target.value }))
                  }
                />
              </div>
              <div className="md:col-span-3 flex justify-end">
                <Button type="submit" disabled={isPending}>
                  Save Metadata
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Receiving Party (Pihak Kedua)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">{bast.receiverName}</p>
            {bast.receiverPosition ? <p>{bast.receiverPosition}</p> : null}
            {bast.receiverPhone ? <p>Tel: {bast.receiverPhone}</p> : null}
            {bast.handoverLocation ? (
              <p className="pt-1 text-slate-500">
                Location: {bast.handoverLocation}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Issuing Party (Pihak Pertama)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">
              {bast.issuerName ?? "—"}
            </p>
            {bast.issuerPosition ? <p>{bast.issuerPosition}</p> : null}
            <p className="pt-1">
              <span className="font-medium text-slate-800">BAST Date:</span>{" "}
              {bast.bastDate}
            </p>
            <p>
              <span className="font-medium text-slate-800">Signed At:</span>{" "}
              {bast.signedAt ? bast.signedAt.slice(0, 10) : "Pending"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Signature &amp; Handover Proof</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-md border border-slate-200 px-2.5 py-2">
              <span className="text-slate-600">Signature Proof</span>
              {signatureDocument ? (
                <a
                  href={`/api/documents/${signatureDocument.id}/download`}
                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                >
                  <Download className="h-3.5 w-3.5" />
                  {signatureDocument.fileName}
                </a>
              ) : (
                <span className="text-slate-400">Not attached</span>
              )}
            </div>

            <div className="flex items-center justify-between rounded-md border border-slate-200 px-2.5 py-2">
              <span className="text-slate-600">Signed BAST Scan</span>
              {attachmentDocument ? (
                <a
                  href={`/api/documents/${attachmentDocument.id}/download`}
                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                >
                  <Download className="h-3.5 w-3.5" />
                  {attachmentDocument.fileName}
                </a>
              ) : (
                <span className="text-slate-400">Not attached</span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {canManage && !isLocked ? (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                Digital Signature Pad (Required to Mark Signed)
              </CardTitle>
              <CardDescription>
                Capture signature directly or upload a signature image/PDF scan.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <SignaturePad
                disabled={isPending}
                onSaveSignature={(file) =>
                  uploadProofFile("signature", file, "Digital signature capture")
                }
              />

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Signature File</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,.pdf"
                  className="hidden"
                  disabled={isPending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) uploadProofFile("signature", file);
                  }}
                />
              </label>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                Upload Signed BAST Scan / Photo Attachment
              </CardTitle>
              <CardDescription>
                Upload counter-signed PDF scan or site installation photo. At
                least a signature or attachment is required before marking
                Signed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                <span>Choose BAST Scan / Photo (PDF, PNG, JPG)</span>
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={isPending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) uploadProofFile("attachment", file);
                  }}
                />
              </label>

              {attachments.length > 0 ? (
                <div className="space-y-1 pt-2">
                  <p className="text-xs font-medium text-slate-700">
                    Previous / Extra Uploads:
                  </p>
                  {attachments.map((doc) => (
                    <a
                      key={doc.id}
                      href={`/api/documents/${doc.id}/download`}
                      className="flex items-center justify-between rounded border border-slate-200 px-2 py-1 text-xs text-blue-600 hover:underline"
                    >
                      <span>{doc.fileName}</span>
                      <Download className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Handed-Over Items ({items.length})
          </CardTitle>
          <CardDescription>
            Verified quantities transferred under {bast.bastNumber}.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">SKU &amp; Item</th>
                <th className="py-2 pr-3 text-right">Quantity</th>
                <th className="py-2 pr-3">Unit</th>
                <th className="py-2">Condition Notes</th>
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
                  <td className="py-2.5 text-slate-500">
                    {item.conditionNotes ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {linkedDeliveryReceipts.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Linked Tanda Terima / Delivery Receipts (
              {linkedDeliveryReceipts.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Receipt #</th>
                  <th className="py-2 pr-3">Kind</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Receiver</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {linkedDeliveryReceipts.map((dr) => (
                  <tr key={dr.id}>
                    <td className="py-2 pr-3 font-mono font-semibold">
                      {dr.receiptNumber}
                    </td>
                    <td className="py-2 pr-3 uppercase">{dr.receiptKind}</td>
                    <td className="py-2 pr-3">{dr.receivedDate}</td>
                    <td className="py-2 pr-3">{dr.receiverName}</td>
                    <td className="py-2">
                      <Badge variant={drStatusBadgeVariant(dr.status)}>
                        {dr.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

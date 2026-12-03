"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, FileUp, Loader2, ScanText, XCircle } from "lucide-react";
import {
  confirmOcrImportAction,
  createOcrJobAction,
  rejectOcrJobAction,
} from "@/actions/ocr.actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type {
  OcrImportJobRecord,
  OcrNormalizedCustomerPoPayload,
  OcrNormalizedTaxInvoicePayload,
  OcrTargetEntityType,
} from "@/types/domain";

interface OcrImportWorkspaceProps {
  initialJobs: OcrImportJobRecord[];
  customers: Array<{ id: string; companyName: string }>;
  invoices: Array<{ id: string; invoiceNumber: string; grandTotal: string }>;
}

export function OcrImportWorkspace({
  initialJobs,
  customers,
  invoices,
}: OcrImportWorkspaceProps) {
  const [jobs, setJobs] = useState<OcrImportJobRecord[]>(initialJobs);
  const [targetEntityType, setTargetEntityType] =
    useState<OcrTargetEntityType>("customer_po");
  const [rawText, setRawText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [selectedCustomerByJob, setSelectedCustomerByJob] = useState<
    Record<string, string>
  >({});
  const [selectedInvoiceByJob, setSelectedInvoiceByJob] = useState<
    Record<string, string>
  >({});

  async function handleStageSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!file) {
      setFeedback({
        type: "error",
        text: "Please select a source file (PDF, image, or text) to stage.",
      });
      return;
    }

    setIsSubmitting(true);
    const formData = new FormData();
    formData.set("targetEntityType", targetEntityType);
    formData.set("rawText", rawText);
    formData.set("file", file);

    const res = await createOcrJobAction(formData);
    setIsSubmitting(false);

    if (!res.ok || !res.data) {
      setFeedback({ type: "error", text: res.error ?? "OCR staging failed." });
      return;
    }

    setJobs((prev) => [res.data!, ...prev]);
    setRawText("");
    setFile(null);
    setFeedback({
      type: "success",
      text: "Document staged and extracted. Review before confirming.",
    });
  }

  async function handleConfirmPo(
    job: OcrImportJobRecord,
    payload: OcrNormalizedCustomerPoPayload,
  ) {
    const customerId = selectedCustomerByJob[job.id] || customers[0]?.id || "";
    if (!customerId) {
      setFeedback({ type: "error", text: "Select a customer first." });
      return;
    }

    setBusyJobId(job.id);
    setFeedback(null);
    const res = await confirmOcrImportAction({
      jobId: job.id,
      customerId,
      externalPoNumber: payload.externalPoNumber || `OCR-${job.id.slice(0, 6)}`,
      poDate: payload.poDate || new Date().toISOString().slice(0, 10),
      currency: payload.currency || "IDR",
      notes: payload.notes,
      items:
        payload.items.length > 0
          ? payload.items.map((item) => ({
              sku: item.skuHint,
              productName: item.description,
              unit: item.unit || "pcs",
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            }))
          : [
              {
                productName: "Imported Item (Review Required)",
                unit: "pcs",
                quantity: "1",
                unitPrice: "0.00",
              },
            ],
    });
    setBusyJobId(null);

    if (!res.ok || !res.data) {
      setFeedback({ type: "error", text: res.error ?? "Confirm failed." });
      return;
    }

    setJobs((prev) =>
      prev.map((j) => (j.id === job.id ? res.data!.job : j)),
    );
    setFeedback({
      type: "success",
      text: "Draft Customer PO created from OCR staging.",
    });
  }

  async function handleConfirmTax(
    job: OcrImportJobRecord,
    payload: OcrNormalizedTaxInvoicePayload,
  ) {
    const invoiceId = selectedInvoiceByJob[job.id] || invoices[0]?.id || "";
    if (!invoiceId) {
      setFeedback({ type: "error", text: "Select a target invoice first." });
      return;
    }

    setBusyJobId(job.id);
    setFeedback(null);
    const res = await confirmOcrImportAction({
      jobId: job.id,
      invoiceId,
      taxInvoiceNumber:
        payload.taxInvoiceNumber || `010.000-26.${job.id.slice(0, 8)}`,
      taxInvoiceDate:
        payload.taxInvoiceDate || new Date().toISOString().slice(0, 10),
      dppAmount: payload.dppAmount || "0.00",
      ppnAmount: payload.ppnAmount || "0.00",
    });
    setBusyJobId(null);

    if (!res.ok || !res.data) {
      setFeedback({ type: "error", text: res.error ?? "Confirm failed." });
      return;
    }

    setJobs((prev) =>
      prev.map((j) => (j.id === job.id ? res.data!.job : j)),
    );
    setFeedback({
      type: "success",
      text: "Faktur Pajak linked from OCR staging.",
    });
  }

  async function handleReject(jobId: string) {
    setBusyJobId(jobId);
    setFeedback(null);
    const res = await rejectOcrJobAction({
      jobId,
      reason: "Rejected during manual OCR review",
    });
    setBusyJobId(null);

    if (!res.ok || !res.data) {
      setFeedback({ type: "error", text: res.error ?? "Reject failed." });
      return;
    }

    setJobs((prev) => prev.map((j) => (j.id === jobId ? res.data! : j)));
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900">
            AI / OCR Document Import (Staging)
          </h1>
          <Badge variant="info">Human-in-the-Loop</Badge>
        </div>
        <p className="text-xs text-slate-500">
          Upload Customer POs or Faktur Pajak documents for structured
          extraction. Extracted drafts always require explicit user confirmation
          before creating transactional records.
        </p>
      </div>

      {feedback ? (
        <Alert variant={feedback.type === "error" ? "destructive" : "success"}>
          {feedback.text}
        </Alert>
      ) : null}

      <Card className="p-4">
        <form onSubmit={handleStageSubmit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Target Document Type
              </label>
              <select
                value={targetEntityType}
                onChange={(e) =>
                  setTargetEntityType(e.target.value as OcrTargetEntityType)
                }
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800"
              >
                <option value="customer_po">Customer PO (Draft PO)</option>
                <option value="tax_invoice">Faktur Pajak (Link to Invoice)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Source File (PDF, PNG/JPG, TXT)
              </label>
              <Input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.json"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Optional OCR / Extracted Text Layer (for immediate parsing)
            </label>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={4}
              placeholder={
                targetEntityType === "customer_po"
                  ? "PO No: CUST-PO-2026-88\nDate: 2026-05-20\nCustomer: PT Nusantara Abadi\nSKU-01 | Ball Valve DN50 | 10 | pcs | 250000"
                  : "010.000-26.00000125\nDate: 2026-05-20\nDPP: 1000000\nPPN: 110000"
              }
              className="w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileUp className="h-4 w-4" />
            )}
            Stage &amp; Extract Document
          </Button>
        </form>
      </Card>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Staged OCR Queue ({jobs.length})
        </h2>

        {jobs.length === 0 ? (
          <Card className="p-8 text-center text-xs text-slate-500">
            <ScanText className="mx-auto mb-2 h-6 w-6 text-slate-400" />
            No OCR import jobs staged yet.
          </Card>
        ) : (
          jobs.map((job) => {
            const payload = job.normalizedPayload;
            const isActionable =
              job.status === "extracted" || job.status === "reviewed";

            return (
              <Card key={job.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      {job.documentFileName ?? job.documentId}
                    </span>
                    <Badge variant="info">{job.targetEntityType}</Badge>
                    <Badge
                      variant={
                        job.status === "confirmed"
                          ? "success"
                          : job.status === "rejected" || job.status === "failed"
                            ? "destructive"
                            : "warning"
                      }
                    >
                      {job.status}
                    </Badge>
                    {job.confidenceScores ? (
                      <span className="text-[11px] text-slate-500">
                        Confidence: {Math.round(job.confidenceScores.overall * 100)}%
                      </span>
                    ) : null}
                  </div>

                  {job.importedEntityId ? (
                    <Link
                      href={
                        (job.targetEntityType === "customer_po"
                          ? `/purchase-orders/${job.importedEntityId}`
                          : "/tax-invoices") as "/dashboard"
                      }
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Open Created Record
                    </Link>
                  ) : null}
                </div>

                {payload?.kind === "customer_po" ? (
                  <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <p>
                        <span className="font-semibold">Ext PO:</span>{" "}
                        {payload.externalPoNumber ?? "-"}
                      </p>
                      <p>
                        <span className="font-semibold">Date:</span>{" "}
                        {payload.poDate ?? "-"}
                      </p>
                      <p>
                        <span className="font-semibold">Customer Hint:</span>{" "}
                        {payload.customerNameHint ?? "-"}
                      </p>
                    </div>
                    <p className="font-semibold text-slate-700">
                      Extracted Line Items ({payload.items.length})
                    </p>
                    {payload.items.map((item) => (
                      <div
                        key={item.lineNo}
                        className="flex flex-wrap justify-between rounded border border-slate-200 bg-white px-2.5 py-1.5"
                      >
                        <span>
                          {item.lineNo}. {item.description}
                          {item.skuHint ? ` (${item.skuHint})` : ""}
                        </span>
                        <span className="font-mono">
                          {item.quantity} {item.unit} @ {item.unitPrice}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : payload?.kind === "tax_invoice" ? (
                  <div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-4">
                    <p>
                      <span className="font-semibold">NSFP:</span>{" "}
                      {payload.taxInvoiceNumber ?? "-"}
                    </p>
                    <p>
                      <span className="font-semibold">Date:</span>{" "}
                      {payload.taxInvoiceDate ?? "-"}
                    </p>
                    <p>
                      <span className="font-semibold">DPP:</span>{" "}
                      {payload.dppAmount}
                    </p>
                    <p>
                      <span className="font-semibold">PPN:</span>{" "}
                      {payload.ppnAmount}
                    </p>
                  </div>
                ) : null}

                {isActionable ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    {payload?.kind === "customer_po" ? (
                      <select
                        value={
                          selectedCustomerByJob[job.id] ??
                          customers[0]?.id ??
                          ""
                        }
                        onChange={(e) =>
                          setSelectedCustomerByJob((prev) => ({
                            ...prev,
                            [job.id]: e.target.value,
                          }))
                        }
                        className="h-9 min-w-[220px] rounded-lg border border-slate-200 bg-white px-3 text-xs"
                      >
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.companyName}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        value={
                          selectedInvoiceByJob[job.id] ?? invoices[0]?.id ?? ""
                        }
                        onChange={(e) =>
                          setSelectedInvoiceByJob((prev) => ({
                            ...prev,
                            [job.id]: e.target.value,
                          }))
                        }
                        className="h-9 min-w-[220px] rounded-lg border border-slate-200 bg-white px-3 text-xs"
                      >
                        {invoices.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber}
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyJobId === job.id}
                        onClick={() => handleReject(job.id)}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyJobId === job.id}
                        onClick={() =>
                          payload?.kind === "customer_po"
                            ? handleConfirmPo(job, payload)
                            : payload?.kind === "tax_invoice"
                              ? handleConfirmTax(job, payload)
                              : undefined
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {payload?.kind === "customer_po"
                          ? "Confirm & Create Draft PO"
                          : "Confirm & Link Faktur Pajak"}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}

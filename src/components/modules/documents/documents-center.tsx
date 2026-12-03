"use client";

import {
  Archive,
  Download,
  Eye,
  FileArchive,
  FolderArchive,
  Plus,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  archiveCenterDocumentAction,
  uploadCenterDocumentAction,
} from "@/actions/document-center.actions";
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
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors/action-result";
import type { DocumentCategory, DocumentCenterItem } from "@/types/domain";

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  quotation: "Quotation",
  customer_po: "Customer PO",
  sales_order: "Sales Order",
  purchase_request: "Purchase Request",
  surat_jalan: "Surat Jalan",
  bast: "BAST",
  delivery_receipt: "Tanda Terima",
  proforma_invoice: "Proforma Invoice",
  invoice: "Invoice",
  faktur_pajak: "Faktur Pajak",
  payment_proof: "Payment Proof",
  kwitansi: "Kwitansi",
  credit_note: "Credit Note",
  debit_note: "Debit Note",
  other: "Other Document",
};

const OPERATIONAL_CATEGORIES: readonly DocumentCategory[] = [
  "surat_jalan",
  "bast",
  "delivery_receipt",
  "sales_order",
  "purchase_request",
  "other",
];

const ALL_CATEGORIES: readonly DocumentCategory[] = [
  "customer_po",
  "faktur_pajak",
  "bast",
  "surat_jalan",
  "delivery_receipt",
  "payment_proof",
  "kwitansi",
  "quotation",
  "proforma_invoice",
  "invoice",
  "credit_note",
  "debit_note",
  "sales_order",
  "purchase_request",
  "other",
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsCenter({
  documents,
  poOptions,
  customerOptions,
  uploaderOptions,
  showPricing,
}: {
  documents: DocumentCenterItem[];
  poOptions: { id: string; poNumber: string }[];
  customerOptions: { id: string; companyName: string }[];
  uploaderOptions: { id: string; fullName: string }[];
  showPricing: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [poFilter, setPoFilter] = useState("all");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [uploaderFilter, setUploaderFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentCenterItem | null>(null);
  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  const availableCategories = showPricing
    ? ALL_CATEGORIES
    : OPERATIONAL_CATEGORIES;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (typeFilter !== "all" && d.documentType !== typeFilter) return false;
      if (poFilter !== "all" && d.purchaseOrderId !== poFilter) return false;
      if (
        showPricing &&
        customerFilter !== "all" &&
        d.customerId !== customerFilter
      ) {
        return false;
      }
      if (uploaderFilter !== "all" && d.uploadedBy !== uploaderFilter) {
        return false;
      }
      const dateStr = d.uploadedAt.slice(0, 10);
      if (dateFrom && dateStr < dateFrom) return false;
      if (dateTo && dateStr > dateTo) return false;
      if (!q) return true;
      return (
        d.fileName.toLowerCase().includes(q) ||
        (d.poNumber ?? "").toLowerCase().includes(q) ||
        (d.externalPoNumber ?? "").toLowerCase().includes(q) ||
        (d.customerName ?? "").toLowerCase().includes(q) ||
        (d.uploadedByName ?? "").toLowerCase().includes(q) ||
        (d.notes ?? "").toLowerCase().includes(q)
      );
    });
  }, [
    documents,
    search,
    typeFilter,
    poFilter,
    customerFilter,
    uploaderFilter,
    dateFrom,
    dateTo,
    showPricing,
  ]);

  function handleUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const fd = new FormData(formEl);
    setFeedback(null);
    startTransition(async () => {
      const res = await uploadCenterDocumentAction(fd);
      setFeedback(res);
      if (res.ok) {
        formEl.reset();
        setUploadOpen(false);
        router.refresh();
      }
    });
  }

  function handleArchive(docId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await archiveCenterDocumentAction(
        docId,
        "Archived from Document Center",
      );
      setFeedback(res);
      if (res.ok) {
        if (previewDoc?.id === docId) setPreviewDoc(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Document Center
          </h1>
          <p className="text-sm text-slate-500">
            Central archive across POs, Surat Jalan, BAST, Faktur Pajak, Payment
            Proofs, and supporting files with secure signed-URL preview.
          </p>
        </div>

        <Button type="button" onClick={() => setUploadOpen((v) => !v)}>
          <Plus className="h-4 w-4" />
          {uploadOpen ? "Close Upload" : "Upload Document"}
        </Button>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {uploadOpen ? (
        <Card className="border-slate-300 shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileArchive className="h-4 w-4 text-slate-700" />
              Upload Document to Archive
            </CardTitle>
            <CardDescription>
              Files are stored securely in tenant-isolated Storage and indexed by
              PO, document type, and uploader.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpload} className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="dc-type">Document Type *</Label>
                <Select
                  id="dc-type"
                  name="documentType"
                  defaultValue="other"
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dc-po">Linked Customer PO (Optional)</Label>
                <Select id="dc-po" name="purchaseOrderId" defaultValue="">
                  <option value="">Unlinked / General Archive</option>
                  {poOptions.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dc-file">File (PDF, Image, Office) *</Label>
                <Input
                  id="dc-file"
                  name="file"
                  type="file"
                  required
                  accept=".pdf,image/png,image/jpeg,image/webp,.csv,.xlsx,.docx"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="dc-notes">Notes</Label>
                <Input
                  id="dc-notes"
                  name="notes"
                  placeholder="Optional reference / description"
                />
              </div>

              <div className="flex items-end justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setUploadOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending ? "Uploading..." : "Upload File"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="space-y-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <FolderArchive className="h-4 w-4 text-slate-500" />
            Archived Files ({filtered.length})
          </CardTitle>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search file name, PO, customer..."
                className="pl-8"
              />
            </div>

            <Select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="all">All Types</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </Select>

            <Select
              value={poFilter}
              onChange={(e) => setPoFilter(e.target.value)}
            >
              <option value="all">All POs</option>
              {poOptions.map((po) => (
                <option key={po.id} value={po.id}>
                  {po.poNumber}
                </option>
              ))}
            </Select>

            {showPricing ? (
              <Select
                value={customerFilter}
                onChange={(e) => setCustomerFilter(e.target.value)}
              >
                <option value="all">All Customers</option>
                {customerOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </Select>
            ) : null}

            <Select
              value={uploaderFilter}
              onChange={(e) => setUploaderFilter(e.target.value)}
            >
              <option value="all">All Uploaders</option>
              {uploaderOptions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </Select>

            <div className="flex items-center gap-1.5 lg:col-span-2">
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Date from"
              />
              <span className="text-xs text-slate-400">to</span>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label="Date to"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No archived documents match the current filters.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">File Name</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">PO / Customer</th>
                  <th className="py-2 pr-3">Uploaded By</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3 text-right">Size</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">
                        {doc.fileName}
                      </p>
                      {doc.notes ? (
                        <p className="max-w-xs truncate text-[11px] text-slate-500">
                          {doc.notes}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant="secondary">
                        {CATEGORY_LABELS[doc.documentType]}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3">
                      {doc.poNumber ? (
                        showPricing && doc.purchaseOrderId ? (
                          <Link
                            href={`/purchase-orders/${doc.purchaseOrderId}`}
                            className="font-mono text-blue-600 hover:underline"
                          >
                            {doc.poNumber}
                          </Link>
                        ) : (
                          <span className="font-mono text-slate-700">
                            {doc.poNumber}
                          </span>
                        )
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      {showPricing && doc.customerName ? (
                        <p className="text-[11px] text-slate-500">
                          {doc.customerName}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {doc.uploadedByName ?? "System"}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {doc.uploadedAt.slice(0, 10)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-slate-500">
                      {formatBytes(doc.fileSizeBytes)}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setPreviewDoc(doc)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Preview
                        </Button>
                        <a
                          href={`/api/documents/${doc.id}/download`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Download className="h-3 w-3" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {previewDoc ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {previewDoc.fileName}
                </p>
                <p className="text-xs text-slate-500">
                  {CATEGORY_LABELS[previewDoc.documentType]} &middot;{" "}
                  {previewDoc.poNumber ?? "General"} &middot;{" "}
                  {formatBytes(previewDoc.fileSizeBytes)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {previewDoc.mimeType === "application/pdf" ||
              previewDoc.mimeType.startsWith("image/") ? (
                <iframe
                  title={previewDoc.fileName}
                  src={`/api/documents/${previewDoc.id}/download?mode=preview`}
                  className="h-[68vh] w-full rounded-lg border border-slate-200 bg-slate-50"
                />
              ) : (
                <Alert variant="info" className="text-xs">
                  Inline browser preview is available for PDF and image files.
                  Download this file to view it locally.
                </Alert>
              )}

              <div className="mt-4 space-y-1 text-xs text-slate-600">
                <p>
                  <span className="font-medium text-slate-800">
                    Uploaded By:
                  </span>{" "}
                  {previewDoc.uploadedByName ?? "System"} on{" "}
                  {previewDoc.uploadedAt.slice(0, 10)}
                </p>
                {previewDoc.notes ? (
                  <p>
                    <span className="font-medium text-slate-800">Notes:</span>{" "}
                    {previewDoc.notes}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={isPending}
                onClick={() => handleArchive(previewDoc.id)}
              >
                <Archive className="h-3.5 w-3.5" />
                Archive File
              </Button>
              <a
                href={`/api/documents/${previewDoc.id}/download`}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Original
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

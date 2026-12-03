"use client";

import { AlertTriangle, FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { uploadTaxInvoiceAction } from "@/actions/tax-invoice.actions";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Alert } from "@/components/ui/alert";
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

export interface EligibleInvoiceForTax {
  id: string;
  invoiceNumber: string;
  poNumber: string;
  customerName: string;
  invoiceDate: string;
  taxBase: string;
  taxTotal: string;
  hasActiveTaxInvoice: boolean;
}

export function TaxInvoiceUploader({
  eligibleInvoices,
  initialInvoiceId,
  onSuccess,
  onCancel,
}: {
  eligibleInvoices: EligibleInvoiceForTax[];
  initialInvoiceId?: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const defaultInvoice =
    eligibleInvoices.find((i) => i.id === initialInvoiceId) ??
    eligibleInvoices.find((i) => !i.hasActiveTaxInvoice) ??
    eligibleInvoices[0];

  const [invoiceId, setInvoiceId] = useState(defaultInvoice?.id ?? "");
  const [taxInvoiceNumber, setTaxInvoiceNumber] = useState("");
  const [taxInvoiceDate, setTaxInvoiceDate] = useState(
    () => defaultInvoice?.invoiceDate ?? new Date().toISOString().slice(0, 10),
  );
  const [dpp, setDpp] = useState(() =>
    defaultInvoice ? String(Number(defaultInvoice.taxBase)) : "0",
  );
  const [ppn, setPpn] = useState(() =>
    defaultInvoice ? String(Number(defaultInvoice.taxTotal)) : "0",
  );
  const [taxRatePercent, setTaxRatePercent] = useState("11");
  const [replaceExistingActive, setReplaceExistingActive] = useState(
    () => defaultInvoice?.hasActiveTaxInvoice ?? false,
  );
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const selectedInv = useMemo(
    () => eligibleInvoices.find((i) => i.id === invoiceId) ?? null,
    [eligibleInvoices, invoiceId],
  );

  function handleInvoiceChange(nextId: string) {
    setInvoiceId(nextId);
    setErrorMsg(null);
    const inv = eligibleInvoices.find((i) => i.id === nextId);
    if (inv) {
      setDpp(String(Number(inv.taxBase)));
      setPpn(String(Number(inv.taxTotal)));
      setTaxInvoiceDate(inv.invoiceDate);
      setReplaceExistingActive(inv.hasActiveTaxInvoice);
    }
  }

  const liveMismatch = useMemo(() => {
    if (!selectedInv) return false;
    const invDpp = Number(selectedInv.taxBase);
    const invPpn = Number(selectedInv.taxTotal);
    const taxDpp = Number(dpp || "0");
    const taxPpn = Number(ppn || "0");
    if (!Number.isFinite(taxDpp) || !Number.isFinite(taxPpn)) return false;
    return Math.abs(taxDpp - invDpp) > 1 || Math.abs(taxPpn - invPpn) > 1;
  }, [selectedInv, dpp, ppn]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!invoiceId) {
      setErrorMsg("Select a finalized Invoice.");
      return;
    }
    if (!file) {
      setErrorMsg("Attach the Faktur Pajak PDF or scan image file.");
      return;
    }

    const fd = new FormData();
    fd.append("invoiceId", invoiceId);
    fd.append("taxInvoiceNumber", taxInvoiceNumber);
    fd.append("taxInvoiceDate", taxInvoiceDate);
    fd.append("dpp", dpp);
    fd.append("ppn", ppn);
    fd.append("taxRatePercent", taxRatePercent);
    fd.append("replaceExistingActive", String(replaceExistingActive));
    if (notes.trim()) fd.append("notes", notes.trim());
    fd.append("file", file);

    startTransition(async () => {
      const res = await uploadTaxInvoiceAction(fd);
      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to upload Faktur Pajak.");
        return;
      }
      setTaxInvoiceNumber("");
      setNotes("");
      setFile(null);
      onSuccess?.();
      router.refresh();
    });
  }

  return (
    <Card className="border-slate-300 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileUp className="h-4 w-4 text-slate-700" />
          Upload &amp; Link Faktur Pajak
        </CardTitle>
        <CardDescription>
          Archive e-Faktur PDF / image to Document Center and link NSFP, DPP,
          and PPN to its commercial Invoice.
        </CardDescription>
      </CardHeader>

      <CardContent>
        {eligibleInvoices.length === 0 ? (
          <Alert variant="warning">
            No finalized Invoices (`issued`, `partially_paid`, `paid`, or
            `overdue`) found yet. Issue an Invoice first.
          </Alert>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="fp-invoice">Target Invoice *</Label>
                <Select
                  id="fp-invoice"
                  value={invoiceId}
                  onChange={(e) => handleInvoiceChange(e.target.value)}
                >
                  {eligibleInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.customerName} ({inv.poNumber})
                      {inv.hasActiveTaxInvoice ? " [Has Active FP]" : ""}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fp-date">Faktur Pajak Date *</Label>
                <Input
                  id="fp-date"
                  type="date"
                  required
                  value={taxInvoiceDate}
                  onChange={(e) => setTaxInvoiceDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fp-number">Tax Invoice Number (NSFP) *</Label>
                <Input
                  id="fp-number"
                  required
                  value={taxInvoiceNumber}
                  onChange={(e) => setTaxInvoiceNumber(e.target.value)}
                  placeholder="e.g. 010.001-26.00000001"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fp-dpp">DPP (Tax Base) *</Label>
                <Input
                  id="fp-dpp"
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={dpp}
                  onChange={(e) => setDpp(e.target.value)}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fp-ppn">PPN (VAT) *</Label>
                <Input
                  id="fp-ppn"
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={ppn}
                  onChange={(e) => setPpn(e.target.value)}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fp-rate">PPN Rate (%)</Label>
                <Input
                  id="fp-rate"
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={taxRatePercent}
                  onChange={(e) => setTaxRatePercent(e.target.value)}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="fp-file">Faktur Pajak PDF / Scan Image *</Label>
                <Input
                  id="fp-file"
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  required
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>

              <div className="space-y-1.5 md:col-span-3">
                <Label htmlFor="fp-notes">Notes</Label>
                <Input
                  id="fp-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional e-Faktur approval code / remarks"
                />
              </div>
            </div>

            {selectedInv ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <span>
                  Invoice Reference Tax Base:{" "}
                  <strong className="text-slate-900">
                    <MoneyDisplay amount={selectedInv.taxBase} />
                  </strong>{" "}
                  &middot; Invoice PPN:{" "}
                  <strong className="text-slate-900">
                    <MoneyDisplay amount={selectedInv.taxTotal} />
                  </strong>
                </span>
                {selectedInv.hasActiveTaxInvoice ? (
                  <label className="flex items-center gap-1.5 font-medium text-amber-800">
                    <input
                      type="checkbox"
                      checked={replaceExistingActive}
                      onChange={(e) =>
                        setReplaceExistingActive(e.target.checked)
                      }
                    />
                    Replace existing active Faktur Pajak (Faktur Pengganti)
                  </label>
                ) : null}
              </div>
            ) : null}

            {liveMismatch ? (
              <Alert variant="warning" className="flex items-start gap-2 text-xs">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    ⚠️ Transaction mismatch detected: Nilai DPP/PPN pada Faktur
                    Pajak tidak sesuai dengan Invoice terkait.
                  </p>
                  <p>
                    You may still archive it if intentional; `MM-TAX-01` alert
                    will flag on both Invoice &amp; PO Transaction Workspace.
                  </p>
                </div>
              </Alert>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              {onCancel ? (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              ) : null}
              <Button type="submit" disabled={isPending}>
                {isPending ? "Uploading..." : "Upload & Link Faktur Pajak"}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

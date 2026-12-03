"use client";

import { FileSpreadsheet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  createProformaInvoiceAction,
  getPoInvoiceAvailabilityAction,
} from "@/actions/invoice.actions";
import type { EligiblePoForInvoice } from "@/components/modules/invoices/invoice-builder";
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
import type { PoItemInvoiceAvailability } from "@/types/domain";

function buildPiDrafts(items: readonly PoItemInvoiceAvailability[]) {
  const next: Record<string, string> = {};
  for (const item of items) {
    next[item.purchaseOrderItemId] = String(Number(item.orderedQty));
  }
  return next;
}

export function ProformaBuilder({
  eligiblePos,
  initialPoId,
  initialItems,
  onCancel,
}: {
  eligiblePos: EligiblePoForInvoice[];
  initialPoId?: string;
  initialItems?: PoItemInvoiceAvailability[];
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isLoadingPo, startLoadingPo] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const defaultPoId =
    initialPoId && eligiblePos.some((p) => p.id === initialPoId)
      ? initialPoId
      : (eligiblePos[0]?.id ?? "");

  const [purchaseOrderId, setPurchaseOrderId] = useState(defaultPoId);
  const [issueDate, setIssueDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [dueDate, setDueDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [paymentTermsLabel, setPaymentTermsLabel] = useState("DP / Pre-Billing");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<PoItemInvoiceAvailability[]>(
    initialItems ?? [],
  );
  const [qtyMap, setQtyMap] = useState<Record<string, string>>(() =>
    initialItems ? buildPiDrafts(initialItems) : {},
  );

  function handlePoChange(nextPoId: string) {
    setPurchaseOrderId(nextPoId);
    setErrorMsg(null);
    if (!nextPoId) {
      setItems([]);
      setQtyMap({});
      return;
    }
    startLoadingPo(async () => {
      const res = await getPoInvoiceAvailabilityAction(nextPoId);
      if (res.ok && res.data) {
        setItems(res.data.items);
        setQtyMap(buildPiDrafts(res.data.items));
      } else if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to load PO items.");
      }
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const lines = items
      .map((item) => ({
        purchaseOrderItemId: item.purchaseOrderItemId,
        quantity: Number(qtyMap[item.purchaseOrderItemId] ?? "0"),
        unitPrice: Number(item.poUnitPrice),
        discountType: item.poDiscountType,
        discountValue: Number(item.poDiscountValue),
        taxRateId: item.poTaxRateId,
      }))
      .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);

    if (lines.length === 0) {
      setErrorMsg("Select at least one line item quantity > 0.");
      return;
    }

    startTransition(async () => {
      const res = await createProformaInvoiceAction({
        purchaseOrderId,
        issueDate,
        dueDate,
        paymentTermsLabel,
        initialStatus: "issued",
        notes: notes.trim() || null,
        items: lines,
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to create Proforma Invoice.");
        return;
      }
      if (res.data?.id) {
        router.push(`/proforma-invoices/${res.data.id}` as "/invoices");
      }
      router.refresh();
    });
  }

  return (
    <Card className="border-slate-300 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileSpreadsheet className="h-4 w-4 text-slate-700" />
          Create Proforma Invoice
        </CardTitle>
        <CardDescription>
          Non-fiscal pre-billing request anchored to a Customer PO. Convert into
          an official final Invoice once delivery or milestone criteria are met.
        </CardDescription>
      </CardHeader>

      <CardContent>
        {eligiblePos.length === 0 ? (
          <Alert variant="warning">No eligible Customer POs found.</Alert>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="pi-po">Customer PO *</Label>
                <Select
                  id="pi-po"
                  value={purchaseOrderId}
                  onChange={(e) => handlePoChange(e.target.value)}
                >
                  {eligiblePos.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber}
                      {po.externalPoNumber ? ` (${po.externalPoNumber})` : ""} —{" "}
                      {po.customerName}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pi-terms">Terms Label</Label>
                <Input
                  id="pi-terms"
                  value={paymentTermsLabel}
                  onChange={(e) => setPaymentTermsLabel(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pi-date">Issue Date *</Label>
                <Input
                  id="pi-date"
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pi-due">Due Date *</Label>
                <Input
                  id="pi-due"
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pi-notes">Notes</Label>
                <Input
                  id="pi-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Proforma remarks"
                />
              </div>
            </div>

            {isLoadingPo ? (
              <p className="text-xs text-slate-500">Loading PO items...</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">SKU &amp; Item</th>
                      <th className="px-3 py-2 text-right">PO Qty</th>
                      <th className="px-3 py-2 text-right">PO Unit Price</th>
                      <th className="px-3 py-2 text-right w-28">PI Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => (
                      <tr key={item.purchaseOrderItemId}>
                        <td className="px-3 py-2 text-slate-400">
                          {item.lineNo}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-900">
                            {item.productNameSnapshot}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {item.skuSnapshot}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {Number(item.orderedQty)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <MoneyDisplay amount={item.poUnitPrice} />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={qtyMap[item.purchaseOrderItemId] ?? "0"}
                            onChange={(e) =>
                              setQtyMap((prev) => ({
                                ...prev,
                                [item.purchaseOrderItemId]: e.target.value,
                              }))
                            }
                            className="h-8 text-right font-mono"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              {onCancel ? (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              ) : null}
              <Button type="submit" disabled={isPending || isLoadingPo}>
                {isPending ? "Creating Proforma..." : "Issue Proforma Invoice"}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

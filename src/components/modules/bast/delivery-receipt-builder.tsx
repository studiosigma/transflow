"use client";

import { PackageCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { createDeliveryReceiptAction } from "@/actions/bast.actions";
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
import type { BastRecord, DeliveryReceiptKind } from "@/types/domain";

export interface PoSummaryOption {
  id: string;
  poNumber: string;
  externalPoNumber: string | null;
  customerName: string;
}

export interface SjSummaryOption {
  id: string;
  sjNumber: string;
  purchaseOrderId: string;
}

export function DeliveryReceiptBuilder({
  pos,
  sjs,
  basts,
  initialPoId,
  initialSjId,
  initialBastId,
  onSuccess,
  onCancel,
}: {
  pos: PoSummaryOption[];
  sjs: SjSummaryOption[];
  basts: BastRecord[];
  initialPoId?: string;
  initialSjId?: string;
  initialBastId?: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchedSj = sjs.find((s) => s.id === initialSjId);
  const matchedBast = basts.find((b) => b.id === initialBastId);

  const [purchaseOrderId, setPurchaseOrderId] = useState(
    matchedBast?.purchaseOrderId ??
      matchedSj?.purchaseOrderId ??
      (initialPoId && pos.some((p) => p.id === initialPoId)
        ? initialPoId
        : (pos[0]?.id ?? "")),
  );
  const [receiptKind, setReceiptKind] =
    useState<DeliveryReceiptKind>("goods");
  const [deliveryOrderId, setDeliveryOrderId] = useState(initialSjId ?? "");
  const [bastId, setBastId] = useState(initialBastId ?? "");
  const [receivedDate, setReceivedDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [receiverName, setReceiverName] = useState(
    matchedBast?.receiverName ?? "",
  );
  const [receiverPosition, setReceiverPosition] = useState(
    matchedBast?.receiverPosition ?? "",
  );
  const [initialStatus, setInitialStatus] = useState<"confirmed" | "draft">(
    "confirmed",
  );
  const [notes, setNotes] = useState("");

  const matchingSjs = useMemo(
    () => sjs.filter((s) => s.purchaseOrderId === purchaseOrderId),
    [sjs, purchaseOrderId],
  );
  const matchingBasts = useMemo(
    () =>
      basts.filter(
        (b) => b.purchaseOrderId === purchaseOrderId && b.status !== "cancelled",
      ),
    [basts, purchaseOrderId],
  );

  function handlePoChange(nextPoId: string) {
    setPurchaseOrderId(nextPoId);
    setDeliveryOrderId("");
    setBastId("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!purchaseOrderId) {
      setErrorMsg("Select a Customer PO.");
      return;
    }

    startTransition(async () => {
      const res = await createDeliveryReceiptAction({
        receiptKind,
        purchaseOrderId,
        deliveryOrderId: deliveryOrderId || null,
        bastId: bastId || null,
        receivedDate,
        receiverName,
        receiverPosition,
        initialStatus,
        notes,
      });

      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to record Delivery Receipt.");
        return;
      }

      onSuccess?.();
      router.refresh();
    });
  }

  return (
    <Card className="border-slate-300 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PackageCheck className="h-4 w-4 text-slate-700" />
          Record Tanda Terima (Goods / Document Handover Receipt)
        </CardTitle>
        <CardDescription>
          Record customer acknowledgment for either goods delivery or physical
          document handover (BAST / Invoice / Faktur Pajak).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {pos.length === 0 ? (
          <Alert variant="warning">
            No verified or active Customer POs available.
          </Alert>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="dr-kind">Handover Type *</Label>
                <Select
                  id="dr-kind"
                  value={receiptKind}
                  onChange={(e) =>
                    setReceiptKind(e.target.value as DeliveryReceiptKind)
                  }
                >
                  <option value="goods">Goods Handover (Tanda Terima Barang)</option>
                  <option value="document">
                    Document Handover (Tanda Terima Dokumen)
                  </option>
                </Select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="dr-po">Customer PO *</Label>
                <Select
                  id="dr-po"
                  value={purchaseOrderId}
                  onChange={(e) => handlePoChange(e.target.value)}
                >
                  {pos.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber}
                      {po.externalPoNumber ? ` (${po.externalPoNumber})` : ""} —{" "}
                      {po.customerName}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dr-sj">Linked Surat Jalan (Optional)</Label>
                <Select
                  id="dr-sj"
                  value={deliveryOrderId}
                  onChange={(e) => setDeliveryOrderId(e.target.value)}
                >
                  <option value="">None</option>
                  {matchingSjs.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.sjNumber}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dr-bast">Linked BAST (Optional)</Label>
                <Select
                  id="dr-bast"
                  value={bastId}
                  onChange={(e) => setBastId(e.target.value)}
                >
                  <option value="">None</option>
                  {matchingBasts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bastNumber} ({b.status})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dr-date">Received Date *</Label>
                <Input
                  id="dr-date"
                  type="date"
                  required
                  value={receivedDate}
                  onChange={(e) => setReceivedDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dr-recv-name">Receiver Name *</Label>
                <Input
                  id="dr-recv-name"
                  required
                  value={receiverName}
                  onChange={(e) => setReceiverName(e.target.value)}
                  placeholder="Recipient / Receptionist name"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dr-recv-pos">Receiver Position</Label>
                <Input
                  id="dr-recv-pos"
                  value={receiverPosition}
                  onChange={(e) => setReceiverPosition(e.target.value)}
                  placeholder="Optional"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dr-status">Initial Status</Label>
                <Select
                  id="dr-status"
                  value={initialStatus}
                  onChange={(e) =>
                    setInitialStatus(e.target.value as "confirmed" | "draft")
                  }
                >
                  <option value="confirmed">Confirmed</option>
                  <option value="draft">Draft</option>
                </Select>
              </div>

              <div className="space-y-1.5 md:col-span-3">
                <Label htmlFor="dr-notes">Notes / Berkas Checklist</Label>
                <Input
                  id="dr-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Received 3 boxes in seal / Received original INV + Faktur Pajak"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              {onCancel ? (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              ) : null}
              <Button type="submit" disabled={isPending}>
                {isPending ? "Recording..." : "Save Tanda Terima"}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

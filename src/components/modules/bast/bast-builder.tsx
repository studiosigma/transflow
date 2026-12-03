"use client";

import { AlertTriangle, ClipboardCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  createBastAction,
  getBastAvailabilityAction,
} from "@/actions/bast.actions";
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
import type { BastItemAvailability } from "@/types/domain";

export interface EligibleSjForBast {
  id: string;
  sjNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  customerName: string;
  shippingAddress: string;
  status: string;
}

export interface EligibleServicePoForBast {
  id: string;
  poNumber: string;
  externalPoNumber: string | null;
  customerName: string;
  shippingAddress: string;
  status: string;
}

interface LineDraft {
  qty: string;
  conditionNotes: string;
}

function buildLineDrafts(
  items: readonly BastItemAvailability[],
): Record<string, LineDraft> {
  const next: Record<string, LineDraft> = {};
  for (const item of items) {
    const key = item.deliveryOrderItemId ?? item.purchaseOrderItemId;
    const rem = Number(item.remainingQty);
    next[key] = {
      qty: rem > 0 ? String(rem) : "0",
      conditionNotes: "Good condition",
    };
  }
  return next;
}

export function BastBuilder({
  eligibleSjs,
  eligibleServicePos,
  initialMode,
  initialSjId,
  initialPoId,
  initialAvailability,
  defaultIssuerName,
  onCancel,
}: {
  eligibleSjs: EligibleSjForBast[];
  eligibleServicePos: EligibleServicePoForBast[];
  initialMode: "surat_jalan" | "service_po";
  initialSjId?: string;
  initialPoId?: string;
  initialAvailability?: BastItemAvailability[] | null;
  defaultIssuerName: string;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isLoadingItems, startLoadingItems] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sourceMode, setSourceMode] = useState<"surat_jalan" | "service_po">(
    initialMode,
  );
  const [selectedSjId, setSelectedSjId] = useState(
    initialSjId && eligibleSjs.some((s) => s.id === initialSjId)
      ? initialSjId
      : (eligibleSjs[0]?.id ?? ""),
  );
  const [selectedPoId, setSelectedPoId] = useState(
    initialPoId && eligibleServicePos.some((p) => p.id === initialPoId)
      ? initialPoId
      : (eligibleServicePos[0]?.id ?? ""),
  );

  const currentSj = eligibleSjs.find((s) => s.id === selectedSjId);
  const currentServicePo = eligibleServicePos.find(
    (p) => p.id === selectedPoId,
  );

  const [bastDate, setBastDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [handoverLocation, setHandoverLocation] = useState(() =>
    initialMode === "surat_jalan"
      ? (currentSj?.shippingAddress ?? "")
      : (currentServicePo?.shippingAddress ?? ""),
  );
  const [receiverName, setReceiverName] = useState("");
  const [receiverPosition, setReceiverPosition] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [issuerName, setIssuerName] = useState(defaultIssuerName);
  const [issuerPosition, setIssuerPosition] = useState("");
  const [initialStatus, setInitialStatus] = useState<"issued" | "draft">(
    "issued",
  );
  const [notes, setNotes] = useState("");

  const [availability, setAvailability] = useState<BastItemAvailability[]>(
    initialAvailability ?? [],
  );
  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraft>>(() =>
    initialAvailability ? buildLineDrafts(initialAvailability) : {},
  );

  function loadAvailability(
    mode: "surat_jalan" | "service_po",
    sourceId: string,
    defaultLoc: string,
  ) {
    setHandoverLocation(defaultLoc);
    if (!sourceId) {
      setAvailability([]);
      setLineDrafts({});
      return;
    }
    startLoadingItems(async () => {
      const res = await getBastAvailabilityAction({ mode, sourceId });
      if (res.ok && res.data) {
        setAvailability(res.data);
        setLineDrafts(buildLineDrafts(res.data));
      } else if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to load BAST availability.");
      }
    });
  }

  function handleModeSwitch(nextMode: "surat_jalan" | "service_po") {
    setErrorMsg(null);
    setSourceMode(nextMode);
    if (nextMode === "surat_jalan") {
      const sj = eligibleSjs.find((s) => s.id === selectedSjId) ?? eligibleSjs[0];
      if (sj) {
        setSelectedSjId(sj.id);
        loadAvailability("surat_jalan", sj.id, sj.shippingAddress);
      } else {
        setAvailability([]);
        setLineDrafts({});
      }
    } else {
      const po =
        eligibleServicePos.find((p) => p.id === selectedPoId) ??
        eligibleServicePos[0];
      if (po) {
        setSelectedPoId(po.id);
        loadAvailability("service_po", po.id, po.shippingAddress);
      } else {
        setAvailability([]);
        setLineDrafts({});
      }
    }
  }

  const exceededItems = useMemo(
    () =>
      availability.filter((item) => {
        const key = item.deliveryOrderItemId ?? item.purchaseOrderItemId;
        const req = Number(lineDrafts[key]?.qty ?? "0");
        const rem = Number(item.remainingQty);
        return Number.isFinite(req) && req > 0 && req > rem;
      }),
    [availability, lineDrafts],
  );

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (sourceMode === "surat_jalan" && !selectedSjId) {
      setErrorMsg("Select a dispatched Surat Jalan first.");
      return;
    }
    if (sourceMode === "service_po" && !selectedPoId) {
      setErrorMsg("Select a Customer PO with service items.");
      return;
    }

    const lines = availability
      .map((item) => {
        const key = item.deliveryOrderItemId ?? item.purchaseOrderItemId;
        const draft = lineDrafts[key];
        const qty = Number(draft?.qty ?? "0");
        return {
          deliveryOrderItemId: item.deliveryOrderItemId,
          purchaseOrderItemId: item.purchaseOrderItemId,
          quantity: qty,
          conditionNotes: draft?.conditionNotes ?? "",
        };
      })
      .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);

    if (lines.length === 0) {
      setErrorMsg("Enter a positive handover quantity for at least one item.");
      return;
    }

    startTransition(async () => {
      const res = await createBastAction({
        purchaseOrderId:
          sourceMode === "service_po" ? selectedPoId : null,
        deliveryOrderId:
          sourceMode === "surat_jalan" ? selectedSjId : null,
        bastDate,
        handoverLocation: handoverLocation.trim() || null,
        receiverName,
        receiverPosition,
        receiverPhone,
        issuerName,
        issuerPosition,
        initialStatus,
        notes,
        items: lines,
      });

      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to create BAST.");
        return;
      }
      if (res.data?.id) {
        router.push(`/bast/${res.data.id}` as "/deliveries");
      }
      router.refresh();
    });
  }

  return (
    <Card className="border-slate-300 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardCheck className="h-4 w-4 text-slate-700" />
          Create BAST (Berita Acara Serah Terima)
        </CardTitle>
        <CardDescription>
          Auto-fill handover quantities from dispatched Surat Jalan (for physical
          goods) or directly from Customer PO (for services). BAST quantity
          cannot exceed remaining source quantity.
        </CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={sourceMode === "surat_jalan" ? "default" : "outline"}
              onClick={() => handleModeSwitch("surat_jalan")}
            >
              From Surat Jalan (Goods)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={sourceMode === "service_po" ? "default" : "outline"}
              onClick={() => handleModeSwitch("service_po")}
            >
              Direct Service PO (No Surat Jalan)
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {sourceMode === "surat_jalan" ? (
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="bast-sj">Source Surat Jalan *</Label>
                <Select
                  id="bast-sj"
                  value={selectedSjId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedSjId(id);
                    const found = eligibleSjs.find((s) => s.id === id);
                    loadAvailability(
                      "surat_jalan",
                      id,
                      found?.shippingAddress ?? "",
                    );
                  }}
                >
                  {eligibleSjs.length === 0 ? (
                    <option value="">
                      No delivered/dispatched Surat Jalan available
                    </option>
                  ) : (
                    eligibleSjs.map((sj) => (
                      <option key={sj.id} value={sj.id}>
                        {sj.sjNumber} ({sj.status}) — {sj.poNumber} ·{" "}
                        {sj.customerName}
                      </option>
                    ))
                  )}
                </Select>
              </div>
            ) : (
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="bast-po">Source Service PO *</Label>
                <Select
                  id="bast-po"
                  value={selectedPoId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedPoId(id);
                    const found = eligibleServicePos.find((p) => p.id === id);
                    loadAvailability(
                      "service_po",
                      id,
                      found?.shippingAddress ?? "",
                    );
                  }}
                >
                  {eligibleServicePos.length === 0 ? (
                    <option value="">
                      No verified/active POs with Service items available
                    </option>
                  ) : (
                    eligibleServicePos.map((po) => (
                      <option key={po.id} value={po.id}>
                        {po.poNumber}
                        {po.externalPoNumber
                          ? ` (${po.externalPoNumber})`
                          : ""}{" "}
                        — {po.customerName}
                      </option>
                    ))
                  )}
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="bast-date">Handover Date *</Label>
              <Input
                id="bast-date"
                type="date"
                required
                value={bastDate}
                onChange={(e) => setBastDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bast-recv-name">Receiver Name *</Label>
              <Input
                id="bast-recv-name"
                required
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                placeholder="Customer PIC / Recipient"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bast-recv-pos">Receiver Position</Label>
              <Input
                id="bast-recv-pos"
                value={receiverPosition}
                onChange={(e) => setReceiverPosition(e.target.value)}
                placeholder="e.g. IT Manager / Procurement"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bast-recv-phone">Receiver Phone</Label>
              <Input
                id="bast-recv-phone"
                value={receiverPhone}
                onChange={(e) => setReceiverPhone(e.target.value)}
                placeholder="Optional"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="bast-location">Handover Location</Label>
              <Input
                id="bast-location"
                value={handoverLocation}
                onChange={(e) => setHandoverLocation(e.target.value)}
                placeholder="Auto-filled from delivery / PO address"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bast-status">Initial Status</Label>
              <Select
                id="bast-status"
                value={initialStatus}
                onChange={(e) =>
                  setInitialStatus(e.target.value as "issued" | "draft")
                }
              >
                <option value="issued">Issued (Ready for Signature)</option>
                <option value="draft">Draft</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bast-issuer-name">Handed Over By</Label>
              <Input
                id="bast-issuer-name"
                value={issuerName}
                onChange={(e) => setIssuerName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bast-issuer-pos">Issuer Position</Label>
              <Input
                id="bast-issuer-pos"
                value={issuerPosition}
                onChange={(e) => setIssuerPosition(e.target.value)}
                placeholder="e.g. Project Engineer / Warehouse Lead"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bast-notes">General Handover Notes</Label>
              <Input
                id="bast-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Scope/remarks"
              />
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Handover Items &amp; Quantity Cap
            </h3>

            {isLoadingItems ? (
              <p className="text-xs text-slate-500">
                Loading source quantities...
              </p>
            ) : availability.length === 0 ? (
              <Alert variant="warning" className="text-xs">
                No eligible items found for the selected source.
              </Alert>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">SKU &amp; Item</th>
                      <th className="px-3 py-2 text-right">Source Qty</th>
                      <th className="px-3 py-2 text-right">Already BAST</th>
                      <th className="px-3 py-2 text-right">Remaining</th>
                      <th className="px-3 py-2 text-right w-32">BAST Qty</th>
                      <th className="px-3 py-2">Condition Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {availability.map((item) => {
                      const key =
                        item.deliveryOrderItemId ?? item.purchaseOrderItemId;
                      const draft = lineDrafts[key] ?? {
                        qty: "0",
                        conditionNotes: "",
                      };
                      const req = Number(draft.qty || "0");
                      const rem = Number(item.remainingQty);
                      const over = Number.isFinite(req) && req > rem;

                      return (
                        <tr
                          key={key}
                          className={over ? "bg-red-50/70" : undefined}
                        >
                          <td className="px-3 py-2 text-slate-400">
                            {item.lineNo}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-medium text-slate-900">
                              {item.productNameSnapshot}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {item.skuSnapshot} &middot; {item.unitSnapshot}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {Number(item.sourceQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-600">
                            {Number(item.allocatedBastQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                            {rem}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Input
                              type="number"
                              min={0}
                              step="any"
                              value={draft.qty}
                              onChange={(e) =>
                                setLineDrafts((prev) => ({
                                  ...prev,
                                  [key]: { ...draft, qty: e.target.value },
                                }))
                              }
                              className={`h-8 text-right font-mono ${
                                over ? "border-red-500" : ""
                              }`}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <Input
                              value={draft.conditionNotes}
                              onChange={(e) =>
                                setLineDrafts((prev) => ({
                                  ...prev,
                                  [key]: {
                                    ...draft,
                                    conditionNotes: e.target.value,
                                  },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {exceededItems.length > 0 ? (
            <Alert variant="destructive" className="flex items-start gap-2.5 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">
                  Quantity BAST melebihi quantity pada sumber (
                  {exceededItems.map((i) => i.skuSnapshot).join(", ")}).
                </p>
                <p>Reduce quantities within remaining available limits.</p>
              </div>
            </Alert>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            {onCancel ? (
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
            ) : null}
            <Button
              type="submit"
              disabled={
                isPending ||
                isLoadingItems ||
                exceededItems.length > 0 ||
                availability.length === 0
              }
            >
              {isPending ? "Saving BAST..." : "Create BAST"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

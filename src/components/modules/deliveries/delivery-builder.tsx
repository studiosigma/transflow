"use client";

import { AlertTriangle, Lock, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  createDeliveryOrderAction,
  getPoAvailabilityAction,
} from "@/actions/delivery.actions";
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
import type {
  PoDeliveryFulfillmentStatus,
  PoItemDeliveryAvailability,
} from "@/types/domain";

export interface EligiblePoForDelivery {
  id: string;
  poNumber: string;
  externalPoNumber: string | null;
  customerName: string;
  shippingAddress: string;
  status: string;
}

export interface EligibleSoForDelivery {
  id: string;
  soNumber: string;
  purchaseOrderId: string;
  shippingAddress: string;
  status: string;
}

interface LineDraft {
  qty: string;
  notes: string;
}

function buildLineDrafts(
  items: readonly PoItemDeliveryAvailability[],
  prefillRemaining: boolean,
): Record<string, LineDraft> {
  const next: Record<string, LineDraft> = {};
  for (const item of items) {
    const rem = Number(item.remainingQty);
    next[item.purchaseOrderItemId] = {
      qty: prefillRemaining && rem > 0 ? String(rem) : "0",
      notes: "",
    };
  }
  return next;
}

export function DeliveryBuilder({
  eligiblePos,
  eligibleSos,
  initialPoId,
  initialSoId,
  initialAvailability,
  canOverrideQty,
  allowOverridePolicy,
  onCancel,
}: {
  eligiblePos: EligiblePoForDelivery[];
  eligibleSos: EligibleSoForDelivery[];
  initialPoId?: string;
  initialSoId?: string;
  initialAvailability?: {
    deliveryStatus: PoDeliveryFulfillmentStatus;
    items: PoItemDeliveryAvailability[];
  } | null;
  canOverrideQty: boolean;
  allowOverridePolicy: boolean;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isLoadingItems, startLoadingItems] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchedInitialSo = eligibleSos.find((s) => s.id === initialSoId);
  const resolvedInitialPoId =
    matchedInitialSo?.purchaseOrderId ??
    (initialPoId && eligiblePos.some((p) => p.id === initialPoId)
      ? initialPoId
      : eligiblePos[0]?.id ?? "");

  const initialPoObj = eligiblePos.find((p) => p.id === resolvedInitialPoId);

  const [purchaseOrderId, setPurchaseOrderId] = useState(resolvedInitialPoId);
  const [salesOrderId, setSalesOrderId] = useState(
    matchedInitialSo?.id ?? "",
  );
  const [deliveryDate, setDeliveryDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [shippingAddress, setShippingAddress] = useState(
    matchedInitialSo?.shippingAddress ?? initialPoObj?.shippingAddress ?? "",
  );
  const [initialStatus, setInitialStatus] = useState<
    "draft" | "prepared" | "delivered"
  >("prepared");
  const [driverName, setDriverName] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [expeditionName, setExpeditionName] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [notes, setNotes] = useState("");

  const [availability, setAvailability] = useState<{
    deliveryStatus: PoDeliveryFulfillmentStatus;
    items: PoItemDeliveryAvailability[];
  } | null>(initialAvailability ?? null);

  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraft>>(() =>
    initialAvailability ? buildLineDrafts(initialAvailability.items, true) : {},
  );

  const [isOverride, setIsOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");

  const selectedPo = useMemo(
    () => eligiblePos.find((p) => p.id === purchaseOrderId) ?? null,
    [eligiblePos, purchaseOrderId],
  );

  const matchingSos = useMemo(
    () => eligibleSos.filter((s) => s.purchaseOrderId === purchaseOrderId),
    [eligibleSos, purchaseOrderId],
  );

  function loadPoAvailability(nextPoId: string) {
    if (!nextPoId) {
      setAvailability(null);
      setLineDrafts({});
      return;
    }
    startLoadingItems(async () => {
      const res = await getPoAvailabilityAction(nextPoId);
      if (res.ok && res.data) {
        setAvailability(res.data);
        setLineDrafts(buildLineDrafts(res.data.items, true));
      } else if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to load PO availability.");
      }
    });
  }

  function handlePoChange(nextPoId: string) {
    setErrorMsg(null);
    setPurchaseOrderId(nextPoId);
    const po = eligiblePos.find((p) => p.id === nextPoId);
    const firstMatchingSo = eligibleSos.find(
      (s) => s.purchaseOrderId === nextPoId,
    );
    setSalesOrderId(firstMatchingSo?.id ?? "");
    setShippingAddress(
      firstMatchingSo?.shippingAddress ?? po?.shippingAddress ?? "",
    );
    setIsOverride(false);
    setOverrideReason("");
    loadPoAvailability(nextPoId);
  }

  function handleSoChange(nextSoId: string) {
    setSalesOrderId(nextSoId);
    const so = eligibleSos.find((s) => s.id === nextSoId);
    if (so) {
      setShippingAddress(so.shippingAddress);
    } else if (selectedPo) {
      setShippingAddress(selectedPo.shippingAddress);
    }
  }

  const exceededSkus = useMemo(() => {
    if (!availability) return [];
    return availability.items.filter((item) => {
      const req = Number(lineDrafts[item.purchaseOrderItemId]?.qty ?? "0");
      const rem = Number(item.remainingQty);
      return Number.isFinite(req) && req > 0 && req > rem;
    });
  }, [availability, lineDrafts]);

  const hasOverDelivery = exceededSkus.length > 0;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!purchaseOrderId) {
      setErrorMsg("Select a Customer PO first.");
      return;
    }
    if (!availability) {
      setErrorMsg("PO item availability is still loading.");
      return;
    }

    const linesToShip = availability.items
      .map((item) => {
        const draft = lineDrafts[item.purchaseOrderItemId];
        const qty = Number(draft?.qty ?? "0");
        return {
          purchaseOrderItemId: item.purchaseOrderItemId,
          quantity: qty,
          notes: draft?.notes ?? "",
        };
      })
      .filter((line) => Number.isFinite(line.quantity) && line.quantity > 0);

    if (linesToShip.length === 0) {
      setErrorMsg(
        "Enter a delivery quantity greater than zero for at least one item.",
      );
      return;
    }

    startTransition(async () => {
      const res = await createDeliveryOrderAction({
        purchaseOrderId,
        salesOrderId: salesOrderId || null,
        deliveryDate,
        shippingAddress: shippingAddress.trim() || null,
        driverName: driverName.trim() || null,
        vehicleNumber: vehicleNumber.trim() || null,
        expeditionName: expeditionName.trim() || null,
        trackingNumber: trackingNumber.trim() || null,
        initialStatus,
        isOverride: hasOverDelivery ? isOverride : false,
        overrideReason: hasOverDelivery && isOverride ? overrideReason : null,
        notes: notes.trim() || null,
        items: linesToShip,
      });

      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to create Surat Jalan.");
        return;
      }

      if (res.data?.id) {
        router.push(`/deliveries/${res.data.id}` as "/deliveries");
      }
      router.refresh();
    });
  }

  return (
    <Card className="border-slate-300 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Truck className="h-4 w-4 text-slate-700" />
          Create Surat Jalan (Partial &amp; Full Delivery)
        </CardTitle>
        <CardDescription>
          Customer, destination address, SKUs, and PO frozen snapshot prices
          auto-populate from the Customer PO. Quantities are strictly checked
          against remaining PO balance.
        </CardDescription>
      </CardHeader>

      <CardContent>
        {eligiblePos.length === 0 ? (
          <Alert variant="warning">
            No verified, processing, or partial Customer POs are available for
            delivery yet.
          </Alert>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

            <Alert variant="info" className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="text-xs">
                Unit prices are automatically snapshotted server-side from the
                PO for downstream BAST/Invoicing and hidden from Surat Jalan
                operational views &amp; printouts.
              </p>
            </Alert>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="sj-po">Customer PO *</Label>
                <Select
                  id="sj-po"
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
                <Label htmlFor="sj-so">Linked Sales Order (Optional)</Label>
                <Select
                  id="sj-so"
                  value={salesOrderId}
                  onChange={(e) => handleSoChange(e.target.value)}
                >
                  <option value="">Direct from Customer PO (no SO)</option>
                  {matchingSos.map((so) => (
                    <option key={so.id} value={so.id}>
                      {so.soNumber} ({so.status})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sj-date">Delivery Date *</Label>
                <Input
                  id="sj-date"
                  type="date"
                  required
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="sj-address">Shipping Address</Label>
                <Input
                  id="sj-address"
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Auto-filled from PO / SO"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sj-status">Initial Status</Label>
                <Select
                  id="sj-status"
                  value={initialStatus}
                  onChange={(e) =>
                    setInitialStatus(
                      e.target.value as "draft" | "prepared" | "delivered",
                    )
                  }
                >
                  <option value="prepared">Prepared (Ready / Reserve Qty)</option>
                  <option value="delivered">Delivered (Dispatched / In Transit)</option>
                  <option value="draft">Draft (Save Plan Only)</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sj-driver">Driver Name</Label>
                <Input
                  id="sj-driver"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Optional"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sj-vehicle">Vehicle Plate Number</Label>
                <Input
                  id="sj-vehicle"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="e.g. B 9123 XYZ"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sj-expedition">Expedition / Courier</Label>
                <Input
                  id="sj-expedition"
                  value={expeditionName}
                  onChange={(e) => setExpeditionName(e.target.value)}
                  placeholder="Internal Fleet / JNE Trucking / etc."
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sj-tracking">Tracking / Resi Number</Label>
                <Input
                  id="sj-tracking"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="Optional"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="sj-notes">Delivery Notes</Label>
                <Input
                  id="sj-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Loading instructions, receiving gate notes, etc."
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Items to Dispatch
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedPo
                      ? `Customer: ${selectedPo.customerName}`
                      : "Select a PO to inspect available balances."}
                  </p>
                </div>

                {availability ? (
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        availability.deliveryStatus === "completed"
                          ? "success"
                          : availability.deliveryStatus === "partial"
                            ? "warning"
                            : "secondary"
                      }
                    >
                      PO Delivery Status: {availability.deliveryStatus}
                    </Badge>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setLineDrafts(buildLineDrafts(availability.items, true))
                      }
                    >
                      Fill Remaining
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setLineDrafts(
                          buildLineDrafts(availability.items, false),
                        )
                      }
                    >
                      Clear Qty
                    </Button>
                  </div>
                ) : null}
              </div>

              {isLoadingItems ? (
                <p className="text-xs text-slate-500">
                  Loading remaining PO quantities...
                </p>
              ) : availability ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">SKU &amp; Item</th>
                        <th className="px-3 py-2 text-right">Ordered</th>
                        <th className="px-3 py-2 text-right">Delivered</th>
                        <th className="px-3 py-2 text-right">Remaining</th>
                        <th className="px-3 py-2 text-right w-32">
                          Deliver Now
                        </th>
                        <th className="px-3 py-2">Line Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {availability.items.map((item) => {
                        const draft = lineDrafts[item.purchaseOrderItemId] ?? {
                          qty: "0",
                          notes: "",
                        };
                        const reqNum = Number(draft.qty || "0");
                        const remNum = Number(item.remainingQty);
                        const lineOver =
                          Number.isFinite(reqNum) && reqNum > remNum;

                        return (
                          <tr
                            key={item.purchaseOrderItemId}
                            className={lineOver ? "bg-amber-50/70" : undefined}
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
                              {Number(item.orderedQty)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-600">
                              {Number(item.deliveredQty)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                              {remNum}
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
                                    [item.purchaseOrderItemId]: {
                                      ...draft,
                                      qty: e.target.value,
                                    },
                                  }))
                                }
                                className={`h-8 text-right font-mono ${
                                  lineOver ? "border-amber-500" : ""
                                }`}
                              />
                            </td>
                            <td className="px-3 py-2">
                              <Input
                                value={draft.notes}
                                onChange={(e) =>
                                  setLineDrafts((prev) => ({
                                    ...prev,
                                    [item.purchaseOrderItemId]: {
                                      ...draft,
                                      notes: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="Serial / batch note"
                                className="h-8 text-xs"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>

            {hasOverDelivery ? (
              <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
                <div className="flex items-start gap-2.5 text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold">
                      Over-Delivery Detected (
                      {exceededSkus.map((s) => s.skuSnapshot).join(", ")})
                    </p>
                    <p>
                      Quantity pengiriman melebihi sisa quantity PO yang
                      tersedia.
                      {!allowOverridePolicy
                        ? " Company policy currently disables over-delivery overrides."
                        : !canOverrideQty
                          ? " Ask an Administrator with over-delivery override permission to authorize."
                          : " Enable Admin override and provide a mandatory reason logged to Audit Trail."}
                    </p>
                  </div>
                </div>

                {canOverrideQty && allowOverridePolicy ? (
                  <div className="space-y-2 border-t border-amber-200 pt-3">
                    <label className="flex items-center gap-2 text-xs font-medium text-amber-950">
                      <input
                        type="checkbox"
                        checked={isOverride}
                        onChange={(e) => setIsOverride(e.target.checked)}
                        className="h-4 w-4 rounded border-amber-400"
                      />
                      Authorize Over-Delivery Override (`delivery.override_qty`)
                    </label>

                    {isOverride ? (
                      <div className="space-y-1">
                        <Label htmlFor="sj-override-reason">
                          Override Reason (Logged to Audit Trail) *
                        </Label>
                        <Input
                          id="sj-override-reason"
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="Explain why over-delivery is authorized (min 5 chars)"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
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
                  (hasOverDelivery &&
                    (!canOverrideQty || !allowOverridePolicy || !isOverride))
                }
              >
                {isPending ? "Creating Surat Jalan..." : "Issue Surat Jalan"}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

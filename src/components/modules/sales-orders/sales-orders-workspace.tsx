"use client";

import { FileSpreadsheet, Plus, Search, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  createPurchaseRequestAction,
  createSalesOrderAction,
} from "@/actions/sales-order.actions";
import { MoneyDisplay } from "@/components/shared/money-display";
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
  PurchaseRequestRecord,
  PurchaseRequestStatus,
  SalesOrderRecord,
  SalesOrderStatus,
} from "@/types/domain";

export interface PoOptionForSoOrPr {
  id: string;
  poNumber: string;
  externalPoNumber: string | null;
  customerName: string;
  shippingAddress: string;
  status: string;
  items: {
    purchaseOrderItemId: string;
    sku: string;
    productName: string;
    unit: string;
    orderedQty: number;
  }[];
}

export function soStatusBadgeVariant(status: SalesOrderStatus) {
  switch (status) {
    case "completed":
      return "success" as const;
    case "confirmed":
    case "processing":
      return "info" as const;
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function prStatusBadgeVariant(status: PurchaseRequestStatus) {
  switch (status) {
    case "received":
      return "success" as const;
    case "approved":
    case "ordered":
      return "info" as const;
    case "submitted":
      return "warning" as const;
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function SalesOrdersWorkspace({
  salesOrders,
  purchaseRequests,
  eligiblePos,
  canManageSo,
  canCreatePr,
  showPricing,
}: {
  salesOrders: SalesOrderRecord[];
  purchaseRequests: PurchaseRequestRecord[];
  eligiblePos: PoOptionForSoOrPr[];
  canManageSo: boolean;
  canCreatePr: boolean;
  showPricing: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"so" | "pr">("so");
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState<"none" | "so" | "pr">("none");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [soForm, setSoForm] = useState(() => ({
    purchaseOrderId: eligiblePos[0]?.id ?? "",
    soDate: new Date().toISOString().slice(0, 10),
    expectedDeliveryDate: "",
    shippingAddress: eligiblePos[0]?.shippingAddress ?? "",
    notes: "",
  }));

  const [prForm, setPrForm] = useState(() => ({
    purchaseOrderId: eligiblePos[0]?.id ?? "",
    salesOrderId: "",
    prDate: new Date().toISOString().slice(0, 10),
    requiredDate: "",
    supplierName: "",
    supplierContact: "",
    notes: "",
  }));

  const selectedPrPo = useMemo(
    () => eligiblePos.find((p) => p.id === prForm.purchaseOrderId),
    [eligiblePos, prForm.purchaseOrderId],
  );

  const [prQuantities, setPrQuantities] = useState<Record<string, string>>({});

  const filteredSos = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return salesOrders;
    return salesOrders.filter(
      (so) =>
        so.soNumber.toLowerCase().includes(q) ||
        so.poNumber.toLowerCase().includes(q) ||
        (so.externalPoNumber ?? "").toLowerCase().includes(q) ||
        so.customerName.toLowerCase().includes(q),
    );
  }, [salesOrders, search]);

  const filteredPrs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return purchaseRequests;
    return purchaseRequests.filter(
      (pr) =>
        pr.prNumber.toLowerCase().includes(q) ||
        pr.poNumber.toLowerCase().includes(q) ||
        (pr.soNumber ?? "").toLowerCase().includes(q) ||
        (pr.supplierName ?? "").toLowerCase().includes(q),
    );
  }, [purchaseRequests, search]);

  function handleCreateSo(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createSalesOrderAction({
        purchaseOrderId: soForm.purchaseOrderId,
        soDate: soForm.soDate,
        expectedDeliveryDate: soForm.expectedDeliveryDate || null,
        shippingAddress: soForm.shippingAddress || null,
        notes: soForm.notes || null,
      });

      if (!res.ok || !res.data?.id) {
        setErrorMsg(res.error ?? "Failed to create Sales Order.");
        return;
      }

      setFormOpen("none");
      router.push(`/sales-orders/${res.data.id}` as "/sales-orders");
      router.refresh();
    });
  }

  function handleCreatePr(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const items = (selectedPrPo?.items ?? [])
      .map((item) => {
        const rawQty =
          prQuantities[item.purchaseOrderItemId] ?? String(item.orderedQty);
        const qty = Number(rawQty);
        return qty > 0
          ? {
              purchaseOrderItemId: item.purchaseOrderItemId,
              quantity: qty,
            }
          : null;
      })
      .filter(Boolean);

    if (items.length === 0) {
      setErrorMsg("Enter a positive quantity for at least one item.");
      return;
    }

    startTransition(async () => {
      const res = await createPurchaseRequestAction({
        purchaseOrderId: prForm.purchaseOrderId,
        salesOrderId: prForm.salesOrderId || null,
        prDate: prForm.prDate,
        requiredDate: prForm.requiredDate || null,
        supplierName: prForm.supplierName || null,
        supplierContact: prForm.supplierContact || null,
        notes: prForm.notes || null,
        items,
      });

      if (!res.ok || !res.data?.id) {
        setErrorMsg(res.error ?? "Failed to create Purchase Request.");
        return;
      }

      setFormOpen("none");
      router.push(`/purchase-requests/${res.data.id}` as "/sales-orders");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Sales Orders &amp; Purchase Requests
            </h1>
            {!showPricing ? (
              <Badge variant="warning">Warehouse View (Prices Hidden)</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Internal order confirmation from verified Customer POs and optional
            supplier procurement requests.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canCreatePr ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setErrorMsg(null);
                setTab("pr");
                setFormOpen(formOpen === "pr" ? "none" : "pr");
              }}
            >
              <ShoppingBag className="h-4 w-4" />
              {formOpen === "pr" ? "Close PR Form" : "New Purchase Request"}
            </Button>
          ) : null}
          {canManageSo ? (
            <Button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setTab("so");
                setFormOpen(formOpen === "so" ? "none" : "so");
              }}
            >
              <Plus className="h-4 w-4" />
              {formOpen === "so" ? "Close SO Form" : "New Sales Order"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex gap-2 border-b border-slate-200 pb-3">
        <Button
          type="button"
          size="sm"
          variant={tab === "so" ? "default" : "outline"}
          onClick={() => setTab("so")}
        >
          Sales Orders ({salesOrders.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "pr" ? "default" : "outline"}
          onClick={() => setTab("pr")}
        >
          Purchase Requests ({purchaseRequests.length})
        </Button>
      </div>

      {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

      {formOpen === "so" && canManageSo ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Sales Order from Verified PO</CardTitle>
            <CardDescription>
              Auto-fills customer, shipping address, items, and price snapshots
              from the verified Customer PO.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {eligiblePos.length === 0 ? (
              <Alert variant="info">
                No verified or active Customer POs available. Verify a Customer
                PO first.
              </Alert>
            ) : (
              <form onSubmit={handleCreateSo} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Verified Customer PO *</Label>
                    <Select
                      required
                      value={soForm.purchaseOrderId}
                      onChange={(e) => {
                        const po = eligiblePos.find(
                          (p) => p.id === e.target.value,
                        );
                        setSoForm({
                          ...soForm,
                          purchaseOrderId: e.target.value,
                          shippingAddress: po?.shippingAddress ?? "",
                        });
                      }}
                    >
                      {eligiblePos.map((po) => (
                        <option key={po.id} value={po.id}>
                          {po.poNumber}
                          {po.externalPoNumber
                            ? ` (${po.externalPoNumber})`
                            : ""}{" "}
                          — {po.customerName}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>SO Date *</Label>
                    <Input
                      type="date"
                      required
                      value={soForm.soDate}
                      onChange={(e) =>
                        setSoForm({ ...soForm, soDate: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Expected Delivery</Label>
                    <Input
                      type="date"
                      value={soForm.expectedDeliveryDate}
                      onChange={(e) =>
                        setSoForm({
                          ...soForm,
                          expectedDeliveryDate: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Shipping Address</Label>
                    <Input
                      value={soForm.shippingAddress}
                      onChange={(e) =>
                        setSoForm({
                          ...soForm,
                          shippingAddress: e.target.value,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Operational Notes</Label>
                  <Input
                    value={soForm.notes}
                    onChange={(e) =>
                      setSoForm({ ...soForm, notes: e.target.value })
                    }
                    placeholder="Warehouse / fulfillment instructions"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setFormOpen("none")}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={isPending}>
                    {isPending ? "Creating..." : "Create Draft Sales Order"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      {formOpen === "pr" && canCreatePr ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Purchase Request (Supplier Procurement)</CardTitle>
            <CardDescription>
              Request supplier procurement linked directly to a Customer PO and
              optional Sales Order.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {eligiblePos.length === 0 ? (
              <Alert variant="info">
                No verified or active Customer POs available for Purchase
                Request.
              </Alert>
            ) : (
              <form onSubmit={handleCreatePr} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-4">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Customer PO *</Label>
                    <Select
                      required
                      value={prForm.purchaseOrderId}
                      onChange={(e) =>
                        setPrForm({
                          ...prForm,
                          purchaseOrderId: e.target.value,
                          salesOrderId: "",
                        })
                      }
                    >
                      {eligiblePos.map((po) => (
                        <option key={po.id} value={po.id}>
                          {po.poNumber} — {po.customerName}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Sales Order (Optional)</Label>
                    <Select
                      value={prForm.salesOrderId}
                      onChange={(e) =>
                        setPrForm({ ...prForm, salesOrderId: e.target.value })
                      }
                    >
                      <option value="">PO-level PR</option>
                      {salesOrders
                        .filter(
                          (so) =>
                            so.purchaseOrderId === prForm.purchaseOrderId &&
                            so.status !== "cancelled",
                        )
                        .map((so) => (
                          <option key={so.id} value={so.id}>
                            {so.soNumber}
                          </option>
                        ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>PR Date *</Label>
                    <Input
                      type="date"
                      required
                      value={prForm.prDate}
                      onChange={(e) =>
                        setPrForm({ ...prForm, prDate: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Supplier Name</Label>
                    <Input
                      placeholder="PT Distributor Utama"
                      value={prForm.supplierName}
                      onChange={(e) =>
                        setPrForm({ ...prForm, supplierName: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Supplier Contact</Label>
                    <Input
                      placeholder="PIC / Phone / Email"
                      value={prForm.supplierContact}
                      onChange={(e) =>
                        setPrForm({
                          ...prForm,
                          supplierContact: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Required Date</Label>
                    <Input
                      type="date"
                      value={prForm.requiredDate}
                      onChange={(e) =>
                        setPrForm({ ...prForm, requiredDate: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Items to Procure (set qty 0 to exclude)</Label>
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    {(selectedPrPo?.items ?? []).map((item) => (
                      <div
                        key={item.purchaseOrderItemId}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-medium text-slate-900">
                            {item.productName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {item.sku} &middot; PO Qty: {item.orderedQty}{" "}
                            {item.unit}
                          </p>
                        </div>
                        <Input
                          type="number"
                          min="0"
                          step="any"
                          className="h-8 w-28 text-right font-mono"
                          value={
                            prQuantities[item.purchaseOrderItemId] ??
                            String(item.orderedQty)
                          }
                          onChange={(e) =>
                            setPrQuantities({
                              ...prQuantities,
                              [item.purchaseOrderItemId]: e.target.value,
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setFormOpen("none")}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={isPending}>
                    {isPending ? "Creating..." : "Create Purchase Request"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              className="pl-9"
              placeholder={
                tab === "so"
                  ? "Search SO #, PO #, or customer..."
                  : "Search PR #, PO #, or supplier..."
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardHeader>

        <CardContent>
          {tab === "so" ? (
            filteredSos.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 py-12 text-center">
                <FileSpreadsheet className="h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  No Sales Orders found
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-2.5 pr-4">SO Number</th>
                      <th className="py-2.5 pr-4">Customer PO</th>
                      <th className="py-2.5 pr-4">Customer &amp; Destination</th>
                      <th className="py-2.5 pr-4">SO Date</th>
                      {showPricing ? (
                        <th className="py-2.5 pr-4 text-right">Order Value</th>
                      ) : null}
                      <th className="py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSos.map((so) => (
                      <tr key={so.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-4">
                          <Link
                            href={`/sales-orders/${so.id}`}
                            className="font-mono font-semibold text-slate-900 hover:text-blue-600 hover:underline"
                          >
                            {so.soNumber}
                          </Link>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs text-slate-700">
                          {so.poNumber}
                          {so.externalPoNumber ? (
                            <span className="block text-[10px] text-slate-400">
                              Ext: {so.externalPoNumber}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-slate-900">
                            {so.customerName}
                          </p>
                          <p className="max-w-xs truncate text-xs text-slate-500">
                            {so.shippingAddress}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600">
                          {so.soDate}
                        </td>
                        {showPricing ? (
                          <td className="py-3 pr-4 text-right text-xs font-semibold text-slate-900">
                            {so.grandTotal !== null ? (
                              <MoneyDisplay
                                amount={so.grandTotal}
                                currency={so.currency}
                              />
                            ) : (
                              "—"
                            )}
                          </td>
                        ) : null}
                        <td className="py-3 text-right">
                          <Badge variant={soStatusBadgeVariant(so.status)}>
                            {so.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredPrs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 py-12 text-center">
              <ShoppingBag className="h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No Purchase Requests found
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">PR Number</th>
                    <th className="py-2.5 pr-4">PO / SO Anchor</th>
                    <th className="py-2.5 pr-4">Supplier</th>
                    <th className="py-2.5 pr-4">PR Date</th>
                    {showPricing ? (
                      <th className="py-2.5 pr-4 text-right">Est. Cost</th>
                    ) : null}
                    <th className="py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPrs.map((pr) => (
                    <tr key={pr.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <Link
                          href={`/purchase-requests/${pr.id}`}
                          className="font-mono font-semibold text-slate-900 hover:text-blue-600 hover:underline"
                        >
                          {pr.prNumber}
                        </Link>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-700">
                        {pr.poNumber}
                        {pr.soNumber ? (
                          <span className="block text-[10px] text-slate-400">
                            {pr.soNumber}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-700">
                        {pr.supplierName ?? "—"}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {pr.prDate}
                      </td>
                      {showPricing ? (
                        <td className="py-3 pr-4 text-right text-xs font-semibold text-slate-900">
                          {pr.estimatedTotal !== null ? (
                            <MoneyDisplay
                              amount={pr.estimatedTotal}
                              currency={pr.currency}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                      ) : null}
                      <td className="py-3 text-right">
                        <Badge variant={prStatusBadgeVariant(pr.status)}>
                          {pr.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import { AlertTriangle, Plus, Printer, Search, Truck } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  DeliveryBuilder,
  type EligiblePoForDelivery,
  type EligibleSoForDelivery,
} from "@/components/modules/deliveries/delivery-builder";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type {
  DeliveryOrderRecord,
  DeliveryStatus,
  PoDeliveryFulfillmentStatus,
  PoItemDeliveryAvailability,
} from "@/types/domain";

export function deliveryStatusBadgeVariant(status: DeliveryStatus) {
  switch (status) {
    case "completed":
      return "success" as const;
    case "delivered":
    case "prepared":
      return "info" as const;
    case "partial":
      return "warning" as const;
    case "cancelled":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function DeliveriesList({
  deliveries,
  eligiblePos,
  eligibleSos,
  initialPoId,
  initialSoId,
  initialAvailability,
  canManage,
  canOverrideQty,
  allowOverridePolicy,
}: {
  deliveries: DeliveryOrderRecord[];
  eligiblePos: EligiblePoForDelivery[];
  eligibleSos: EligibleSoForDelivery[];
  initialPoId?: string;
  initialSoId?: string;
  initialAvailability?: {
    deliveryStatus: PoDeliveryFulfillmentStatus;
    items: PoItemDeliveryAvailability[];
  } | null;
  canManage: boolean;
  canOverrideQty: boolean;
  allowOverridePolicy: boolean;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [showBuilder, setShowBuilder] = useState(() =>
    Boolean(canManage && (initialPoId || initialSoId)),
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deliveries.filter((d) => {
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.sjNumber.toLowerCase().includes(q) ||
        d.poNumber.toLowerCase().includes(q) ||
        (d.externalPoNumber ?? "").toLowerCase().includes(q) ||
        (d.soNumber ?? "").toLowerCase().includes(q) ||
        d.customerName.toLowerCase().includes(q) ||
        (d.driverName ?? "").toLowerCase().includes(q) ||
        (d.trackingNumber ?? "").toLowerCase().includes(q)
      );
    });
  }, [deliveries, search, statusFilter]);

  const counts = useMemo(() => {
    let activeTransit = 0;
    let partial = 0;
    let completed = 0;
    let overrides = 0;
    for (const d of deliveries) {
      if (d.status === "prepared" || d.status === "delivered") activeTransit += 1;
      if (d.status === "partial") partial += 1;
      if (d.status === "completed") completed += 1;
      if (d.isOverride) overrides += 1;
    }
    return { activeTransit, partial, completed, overrides };
  }, [deliveries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <Link
          href="/deliveries"
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
        >
          Surat Jalan (Deliveries)
        </Link>
        <Link
          href={"/bast" as "/deliveries"}
          className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
        >
          BAST &amp; Tanda Terima
        </Link>
      </div>

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Surat Jalan &amp; Deliveries
          </h1>
          <p className="text-sm text-slate-500">
            Control partial and full dispatches against Customer PO quantities
            with strict Warehouse price isolation.
          </p>
        </div>

        {canManage ? (
          <Button
            type="button"
            onClick={() => setShowBuilder((v) => !v)}
          >
            <Plus className="h-4 w-4" />
            {showBuilder ? "Hide Builder" : "New Surat Jalan"}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Total Surat Jalan
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-slate-900">
            {deliveries.length}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Prepared / In Transit
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-blue-700">
            {counts.activeTransit}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Partial / Completed
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-emerald-700">
            {counts.partial} / {counts.completed}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-slate-500">
              Qty Overrides Logged
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-amber-700">
            {counts.overrides}
          </CardContent>
        </Card>
      </div>

      {showBuilder && canManage ? (
        <DeliveryBuilder
          eligiblePos={eligiblePos}
          eligibleSos={eligibleSos}
          initialPoId={initialPoId}
          initialSoId={initialSoId}
          initialAvailability={initialAvailability}
          canOverrideQty={canOverrideQty}
          allowOverridePolicy={allowOverridePolicy}
          onCancel={() => setShowBuilder(false)}
        />
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <Truck className="h-4 w-4 text-slate-500" />
            Dispatch Register ({filtered.length})
          </CardTitle>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search SJ, PO, SO, customer..."
                className="pl-8"
              />
            </div>

            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-40"
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="prepared">Prepared</option>
              <option value="delivered">Delivered</option>
              <option value="partial">Partial</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No Surat Jalan records match the current filter.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">SJ Number</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">PO / SO Ref</th>
                  <th className="py-2 pr-3">Driver / Fleet</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/deliveries/${d.id}` as "/deliveries"}
                          className="font-mono font-semibold text-blue-600 hover:underline"
                        >
                          {d.sjNumber}
                        </Link>
                        {d.isOverride ? (
                          <span title={d.overrideReason ?? "Over-delivery override"}>
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {d.deliveryDate}
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">
                        {d.customerName}
                      </p>
                      <p className="max-w-xs truncate text-[11px] text-slate-500">
                        {d.shippingAddress}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-700">
                      <p>{d.poNumber}</p>
                      {d.soNumber ? (
                        <p className="text-[11px] text-slate-500">
                          {d.soNumber}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      <p>{d.driverName ?? d.expeditionName ?? "—"}</p>
                      {d.vehicleNumber || d.trackingNumber ? (
                        <p className="font-mono text-[11px] text-slate-400">
                          {d.vehicleNumber ?? d.trackingNumber}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={deliveryStatusBadgeVariant(d.status)}>
                        {d.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/deliveries/${d.id}` as "/deliveries"}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Detail
                        </Link>
                        <Link
                          href={`/deliveries/${d.id}/print` as "/deliveries"}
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}

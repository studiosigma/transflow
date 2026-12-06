"use client";

import { ArrowRightLeft, Plus, Search, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  convertQuotationToPoAction,
  createPurchaseOrderAction,
  uploadPurchaseOrderDocumentAction,
} from "@/actions/purchase-order.actions";
import { PoEditor } from "@/components/modules/purchase-orders/po-editor";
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
  CustomerContact,
  CustomerListItem,
  PoStatus,
  ProductCatalogItem,
  PurchaseOrderRecord,
  QuotationRecord,
  TaxCalculationMode,
  TaxRate,
} from "@/types/domain";

export function poStatusBadgeVariant(status: PoStatus) {
  switch (status) {
    case "completed":
      return "success" as const;
    case "verified":
    case "processing":
      return "info" as const;
    case "partial":
      return "warning" as const;
    case "cancelled":
      return "destructive" as const;
    case "received":
      return "secondary" as const;
  }
}

export function PurchaseOrdersList({
  purchaseOrders,
  approvedQuotations,
  customers,
  contacts,
  products,
  taxRates,
  defaultTaxRateId,
  taxCalculationMode,
  defaultPaymentTermsDays,
  currency,
  canManage,
}: {
  purchaseOrders: PurchaseOrderRecord[];
  approvedQuotations: QuotationRecord[];
  customers: CustomerListItem[];
  contacts: CustomerContact[];
  products: ProductCatalogItem[];
  taxRates: TaxRate[];
  defaultTaxRateId: string | null;
  taxCalculationMode: TaxCalculationMode;
  defaultPaymentTermsDays: number;
  currency: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [mode, setMode] = useState<"none" | "manual" | "convert">("none");
  const [convertError, setConvertError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [convertForm, setConvertForm] = useState(() => ({
    quotationId: approvedQuotations[0]?.id ?? "",
    externalPoNumber: "",
    poDate: new Date().toISOString().slice(0, 10),
    expectedDeliveryDate: "",
    notes: "",
  }));
  const [convertFile, setConvertFile] = useState<File | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseOrders.filter((po) => {
      if (statusFilter !== "all" && po.status !== statusFilter) return false;
      if (!q) return true;
      return (
        po.poNumber.toLowerCase().includes(q) ||
        (po.externalPoNumber ?? "").toLowerCase().includes(q) ||
        po.customerName.toLowerCase().includes(q) ||
        po.customerCode.toLowerCase().includes(q)
      );
    });
  }, [purchaseOrders, search, statusFilter]);

  function handleConvertSubmit(e: React.FormEvent) {
    e.preventDefault();
    setConvertError(null);
    startTransition(async () => {
      const res = await convertQuotationToPoAction({
        quotationId: convertForm.quotationId,
        externalPoNumber: convertForm.externalPoNumber || null,
        poDate: convertForm.poDate,
        expectedDeliveryDate: convertForm.expectedDeliveryDate || null,
        notes: convertForm.notes || null,
      });

      if (!res.ok || !res.data?.id) {
        setConvertError(res.error ?? "Failed to convert Quotation.");
        return;
      }

      if (convertFile) {
        const fd = new FormData();
        fd.append("file", convertFile);
        fd.append("notes", "Customer PO Source PDF");
        await uploadPurchaseOrderDocumentAction(res.data.id, fd);
      }

      setMode("none");
      router.push(`/purchase-orders/${res.data.id}` as "/purchase-orders");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Customer POs
            </h1>
            <Badge variant="secondary">{filtered.length} records</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Primary transaction anchors linking Quotations, Sales Orders,
            Deliveries, BAST, Invoices, and Collections.
          </p>
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setMode(mode === "convert" ? "none" : "convert")}
            >
              <ArrowRightLeft className="h-4 w-4" />
              {mode === "convert" ? "Close Convert" : "Convert Quotation"}
            </Button>
            <Button
              type="button"
              onClick={() => setMode(mode === "manual" ? "none" : "manual")}
            >
              <Plus className="h-4 w-4" />
              {mode === "manual" ? "Close Form" : "New Manual PO"}
            </Button>
          </div>
        ) : null}
      </div>

      {mode === "convert" && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Convert Approved Quotation to Customer PO</CardTitle>
            <CardDescription>
              Preserves exact Quotation line items, price snapshots, discounts,
              and tax configuration.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {approvedQuotations.length === 0 ? (
              <Alert variant="info">
                No Approved Quotations available yet. Approve a Quotation first
                or record a Manual PO.
              </Alert>
            ) : (
              <form onSubmit={handleConvertSubmit} className="space-y-4">
                {convertError ? (
                  <Alert variant="destructive">{convertError}</Alert>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Approved Quotation *</Label>
                    <Select
                      required
                      value={convertForm.quotationId}
                      onChange={(e) =>
                        setConvertForm({
                          ...convertForm,
                          quotationId: e.target.value,
                        })
                      }
                    >
                      {approvedQuotations.map((qt) => (
                        <option key={qt.id} value={qt.id}>
                          {qt.quotationNumber} — {qt.customerName}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Nomor PO Customer (Sesuai Dokumen PO)</Label>
                    <Input
                      placeholder="mis. PO/ABC/XII/2026/088"
                      value={convertForm.externalPoNumber}
                      onChange={(e) =>
                        setConvertForm({
                          ...convertForm,
                          externalPoNumber: e.target.value,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>PO Date *</Label>
                    <Input
                      type="date"
                      required
                      value={convertForm.poDate}
                      onChange={(e) =>
                        setConvertForm({
                          ...convertForm,
                          poDate: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Expected Delivery</Label>
                    <Input
                      type="date"
                      value={convertForm.expectedDeliveryDate}
                      onChange={(e) =>
                        setConvertForm({
                          ...convertForm,
                          expectedDeliveryDate: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Customer PO PDF (Optional)</Label>
                    <Input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      onChange={(e) =>
                        setConvertFile(e.target.files?.[0] ?? null)
                      }
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setMode("none")}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={isPending}>
                    {isPending ? "Converting..." : "Create PO from Quotation"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      {mode === "manual" && canManage ? (
        <PoEditor
          customers={customers}
          contacts={contacts}
          products={products}
          taxRates={taxRates}
          defaultTaxRateId={defaultTaxRateId}
          taxCalculationMode={taxCalculationMode}
          defaultPaymentTermsDays={defaultPaymentTermsDays}
          currency={currency}
          submitLabel="Record Customer PO"
          onSubmitPayload={createPurchaseOrderAction}
          onSuccess={(res) => {
            const data = res.data as { id?: string } | undefined;
            setMode("none");
            if (data?.id) {
              router.push(`/purchase-orders/${data.id}` as "/purchase-orders");
            }
            router.refresh();
          }}
          onCancel={() => setMode("none")}
        />
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search PO #, External PO #, or customer..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <Select
              className="w-44"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="received">Received</option>
              <option value="verified">Verified</option>
              <option value="processing">Processing</option>
              <option value="partial">Partial</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 py-12 text-center">
              <ShoppingCart className="h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No Customer POs found
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Convert an Approved Quotation or record a Manual Customer PO.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">PO Number</th>
                    <th className="py-2.5 pr-4">Customer</th>
                    <th className="py-2.5 pr-4">Quotation Ref</th>
                    <th className="py-2.5 pr-4">PO Date</th>
                    <th className="py-2.5 pr-4 text-right">PO Value</th>
                    <th className="py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((po) => (
                    <tr key={po.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <Link
                          href={`/purchase-orders/${po.id}`}
                          className="font-mono font-semibold text-slate-900 hover:text-blue-600 hover:underline"
                        >
                          {po.poNumber}
                        </Link>
                        {po.externalPoNumber ? (
                          <p className="font-mono text-[11px] text-slate-500">
                            Ext: {po.externalPoNumber}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">
                          {po.customerName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {po.customerContactName ?? po.customerCode}
                        </p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                        {po.quotationId && po.quotationNumber ? (
                          <Link
                            href={`/quotations/${po.quotationId}`}
                            className="text-blue-600 hover:underline"
                          >
                            {po.quotationNumber}
                          </Link>
                        ) : (
                          "Direct PO"
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        <p>{po.poDate}</p>
                        {po.expectedDeliveryDate ? (
                          <p className="text-slate-400">
                            Due: {po.expectedDeliveryDate}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 text-right text-xs font-semibold text-slate-900">
                        <MoneyDisplay
                          amount={po.grandTotal}
                          currency={po.currency}
                        />
                      </td>
                      <td className="py-3 text-right">
                        <Badge variant={poStatusBadgeVariant(po.status)}>
                          {po.status}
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

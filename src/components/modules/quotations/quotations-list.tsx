"use client";

import { FileText, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createQuotationAction } from "@/actions/quotation.actions";
import { QuotationEditor } from "@/components/modules/quotations/quotation-editor";
import { MoneyDisplay } from "@/components/shared/money-display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type {
  CustomerContact,
  CustomerListItem,
  ProductCatalogItem,
  QuotationRecord,
  QuotationStatus,
  TaxCalculationMode,
  TaxRate,
} from "@/types/domain";

export function quotationStatusBadgeVariant(status: QuotationStatus) {
  switch (status) {
    case "approved":
      return "success" as const;
    case "sent":
      return "info" as const;
    case "negotiation":
      return "warning" as const;
    case "rejected":
    case "expired":
      return "destructive" as const;
    case "draft":
      return "secondary" as const;
  }
}

export function QuotationsList({
  quotations,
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
  quotations: QuotationRecord[];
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
  const [showCreate, setShowCreate] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quotations.filter((qt) => {
      if (statusFilter !== "all" && qt.effectiveStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        qt.quotationNumber.toLowerCase().includes(q) ||
        qt.customerName.toLowerCase().includes(q) ||
        qt.customerCode.toLowerCase().includes(q)
      );
    });
  }, [quotations, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Quotations
            </h1>
            <Badge variant="secondary">{filtered.length} records</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Corporate price proposals with immutable price snapshots, validity
            tracking, and approval workflow.
          </p>
        </div>

        {canManage ? (
          <Button type="button" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" />
            {showCreate ? "Close Builder" : "New Quotation"}
          </Button>
        ) : null}
      </div>

      {showCreate && canManage ? (
        <QuotationEditor
          customers={customers}
          contacts={contacts}
          products={products}
          taxRates={taxRates}
          defaultTaxRateId={defaultTaxRateId}
          taxCalculationMode={taxCalculationMode}
          defaultPaymentTermsDays={defaultPaymentTermsDays}
          currency={currency}
          submitLabel="Create Draft Quotation"
          onSubmitPayload={createQuotationAction}
          onSuccess={(res) => {
            const data = res.data as { id?: string } | undefined;
            setShowCreate(false);
            if (data?.id) {
              router.push(`/quotations/${data.id}` as "/quotations");
            }
            router.refresh();
          }}
          onCancel={() => setShowCreate(false)}
        />
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search QT number or customer..."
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
              <option value="draft">Draft</option>
              <option value="sent">Sent</option>
              <option value="negotiation">Negotiation</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="expired">Expired</option>
            </Select>
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 py-12 text-center">
              <FileText className="h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No quotations found
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Create a quotation to start the integrated transaction flow.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Quotation #</th>
                    <th className="py-2.5 pr-4">Customer &amp; PIC</th>
                    <th className="py-2.5 pr-4">Dates</th>
                    <th className="py-2.5 pr-4">Terms</th>
                    <th className="py-2.5 pr-4 text-right">Grand Total</th>
                    <th className="py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((qt) => (
                    <tr key={qt.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <Link
                          href={`/quotations/${qt.id}`}
                          className="font-mono font-semibold text-slate-900 hover:text-blue-600 hover:underline"
                        >
                          {qt.quotationNumber}
                        </Link>
                        <p className="text-[11px] text-slate-400">
                          Rev. {qt.revisionNo}
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">
                          {qt.customerName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {qt.customerContactName ?? qt.customerCode}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        <p>Issued: {qt.quotationDate}</p>
                        <p className="text-slate-400">Valid: {qt.validUntil}</p>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {qt.paymentTermsLabel}
                      </td>
                      <td className="py-3 pr-4 text-right text-xs font-semibold text-slate-900">
                        <MoneyDisplay
                          amount={qt.grandTotal}
                          currency={qt.currency}
                        />
                      </td>
                      <td className="py-3 text-right">
                        <Badge
                          variant={quotationStatusBadgeVariant(
                            qt.effectiveStatus,
                          )}
                        >
                          {qt.effectiveStatus}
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

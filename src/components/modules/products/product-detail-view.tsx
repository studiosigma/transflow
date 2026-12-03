"use client";

import {
  Archive,
  ArrowLeft,
  Clock,
  Lock,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  setProductArchiveAction,
  updateProductAction,
  updateProductPriceAction,
} from "@/actions/product.actions";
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
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  ProductCategory,
  ProductDetailData,
  ProductItemType,
  ProductTaxCategory,
  TaxRate,
} from "@/types/domain";

export function ProductDetailView({
  detail,
  categories,
  taxRates,
  currency,
  canManagePrices,
  showPricing,
}: {
  detail: ProductDetailData;
  categories: ProductCategory[];
  taxRates: TaxRate[];
  currency: string;
  canManagePrices: boolean;
  showPricing: boolean;
}) {
  const router = useRouter();
  const { product, priceHistory } = detail;
  const [feedback, setFeedback] = useState<ActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const isArchived = Boolean(product.archivedAt);
  const readOnlyMeta = !canManagePrices || isArchived;

  const [meta, setMeta] = useState({
    id: product.id,
    categoryId: product.categoryId ?? "",
    sku: product.sku,
    name: product.name,
    brand: product.brand ?? "",
    description: product.description ?? "",
    unit: product.unit,
    itemType: product.itemType,
    taxCategory: product.taxCategory,
    defaultTaxRateId: product.defaultTaxRateId ?? "",
    isActive: product.isActive,
  });

  const [priceForm, setPriceForm] = useState({
    productId: product.id,
    currency: product.currentPrice?.currency ?? currency,
    costPrice: product.currentPrice?.costPrice ?? "0.00",
    sellingPrice: product.currentPrice?.sellingPrice ?? "0.00",
    effectiveDate: new Date().toISOString().slice(0, 10),
    reason: "",
  });

  function runAction(fn: () => Promise<ActionResult>) {
    setFeedback(null);
    startTransition(async () => {
      const res = await fn();
      setFeedback(res);
      if (res.ok) {
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <Link
            href="/products"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Products
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {product.name}
            </h1>
            <Badge variant="secondary" className="font-mono">
              {product.sku}
            </Badge>
            <Badge variant="info" className="capitalize">
              {product.itemType}
            </Badge>
            {isArchived ? <Badge variant="warning">Archived</Badge> : null}
          </div>
          <p className="text-xs text-slate-500">
            Unit: {product.unit}
            {product.brand ? ` · Brand: ${product.brand}` : ""}
            {product.categoryName ? ` · Category: ${product.categoryName}` : ""}
          </p>
        </div>

        {canManagePrices ? (
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() =>
              runAction(() =>
                setProductArchiveAction({
                  productId: product.id,
                  archive: !isArchived,
                }),
              )
            }
          >
            {isArchived ? (
              <>
                <RotateCcw className="h-4 w-4" />
                Restore Product
              </>
            ) : (
              <>
                <Archive className="h-4 w-4" />
                Archive Product
              </>
            )}
          </Button>
        ) : null}
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {showPricing ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Current Selling Price</CardDescription>
              <CardTitle className="text-xl">
                {product.currentPrice ? (
                  <MoneyDisplay
                    amount={product.currentPrice.sellingPrice}
                    currency={product.currentPrice.currency}
                  />
                ) : (
                  "—"
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500">
              Effective from {product.currentPrice?.effectiveFrom ?? "—"}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Current Cost Price</CardDescription>
              <CardTitle className="text-xl">
                {product.currentPrice ? (
                  <MoneyDisplay
                    amount={product.currentPrice.costPrice}
                    currency={product.currentPrice.currency}
                  />
                ) : (
                  "—"
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500">
              Snapshotted onto new transactions for profit calculation
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Unit Gross Margin</CardDescription>
              <CardTitle className="text-xl text-emerald-700">
                {product.grossMarginAmount !== null ? (
                  <MoneyDisplay
                    amount={product.grossMarginAmount}
                    currency={product.currentPrice?.currency ?? currency}
                  />
                ) : (
                  "—"
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500">
              Margin: {product.grossMarginPercent ?? "0.00"}%
            </CardContent>
          </Card>
        </div>
      ) : (
        <Alert variant="info" className="flex items-start gap-2.5">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="text-xs">
            <p className="font-semibold">Pricing &amp; Margin Isolated</p>
            <p className="mt-0.5">
              Cost price, selling price, gross margin, and price history are
              hidden for Warehouse accounts per Business Rule 1.4.
            </p>
          </div>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Catalog Metadata</CardTitle>
            <CardDescription>
              {readOnlyMeta
                ? "Read-only product specification."
                : "Edit catalog metadata without altering active prices or past transaction snapshots."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>SKU</Label>
                <Input
                  disabled={readOnlyMeta}
                  value={meta.sku}
                  onChange={(e) =>
                    setMeta({ ...meta, sku: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Product Name</Label>
                <Input
                  disabled={readOnlyMeta}
                  value={meta.name}
                  onChange={(e) => setMeta({ ...meta, name: e.target.value })}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  disabled={readOnlyMeta}
                  value={meta.categoryId}
                  onChange={(e) =>
                    setMeta({ ...meta, categoryId: e.target.value })
                  }
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Brand</Label>
                <Input
                  disabled={readOnlyMeta}
                  value={meta.brand}
                  onChange={(e) => setMeta({ ...meta, brand: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Unit</Label>
                <Input
                  disabled={readOnlyMeta}
                  value={meta.unit}
                  onChange={(e) => setMeta({ ...meta, unit: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Item Type</Label>
                <Select
                  disabled={readOnlyMeta}
                  value={meta.itemType}
                  onChange={(e) =>
                    setMeta({
                      ...meta,
                      itemType: e.target.value as ProductItemType,
                    })
                  }
                >
                  <option value="goods">Goods</option>
                  <option value="service">Service</option>
                </Select>
              </div>
            </div>

            {showPricing ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Tax Category</Label>
                  <Select
                    disabled={readOnlyMeta}
                    value={meta.taxCategory}
                    onChange={(e) =>
                      setMeta({
                        ...meta,
                        taxCategory: e.target.value as ProductTaxCategory,
                      })
                    }
                  >
                    <option value="taxable">Taxable</option>
                    <option value="exempt">Exempt</option>
                    <option value="zero_rated">Zero Rated</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Default Tax Rate</Label>
                  <Select
                    disabled={readOnlyMeta}
                    value={meta.defaultTaxRateId}
                    onChange={(e) =>
                      setMeta({ ...meta, defaultTaxRateId: e.target.value })
                    }
                  >
                    <option value="">Company Default</option>
                    {taxRates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({Number(t.ratePercent).toFixed(2)}%)
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label>Description / Specification</Label>
              <Input
                disabled={readOnlyMeta}
                value={meta.description}
                onChange={(e) =>
                  setMeta({ ...meta, description: e.target.value })
                }
              />
            </div>

            {!readOnlyMeta ? (
              <Button
                type="button"
                disabled={isPending}
                onClick={() => runAction(() => updateProductAction(meta))}
              >
                {isPending ? "Saving..." : "Save Catalog Details"}
              </Button>
            ) : null}
          </CardContent>
        </Card>

        {showPricing ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="h-4 w-4 text-blue-600" />
                Update Price List
              </CardTitle>
              <CardDescription>
                Appends an immutable entry to Price History. Existing POs and
                Invoices keep their historical price snapshots.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!canManagePrices || isArchived ? (
                <p className="text-xs text-slate-500">
                  {isArchived
                    ? "Restore product before updating prices."
                    : "Only Administrators (or users with product.manage_prices) may update master prices."}
                </p>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label>New Cost Price ({priceForm.currency})</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={priceForm.costPrice}
                      onChange={(e) =>
                        setPriceForm({
                          ...priceForm,
                          costPrice: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>New Selling Price ({priceForm.currency})</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={priceForm.sellingPrice}
                      onChange={(e) =>
                        setPriceForm({
                          ...priceForm,
                          sellingPrice: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Effective Date</Label>
                    <Input
                      type="date"
                      value={priceForm.effectiveDate}
                      onChange={(e) =>
                        setPriceForm({
                          ...priceForm,
                          effectiveDate: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Reason for Change *</Label>
                    <Input
                      placeholder="e.g. Principal Q4 price revision"
                      value={priceForm.reason}
                      onChange={(e) =>
                        setPriceForm({ ...priceForm, reason: e.target.value })
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    className="w-full"
                    disabled={isPending}
                    onClick={() =>
                      runAction(async () => {
                        const res = await updateProductPriceAction(priceForm);
                        if (res.ok) {
                          setPriceForm((prev) => ({ ...prev, reason: "" }));
                        }
                        return res;
                      })
                    }
                  >
                    {isPending ? "Updating..." : "Publish New Price"}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      {showPricing ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-slate-600" />
              Immutable Price History ({priceHistory.length})
            </CardTitle>
            <CardDescription>
              Append-only chronological price ledger protected at the database
              trigger level.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {priceHistory.length === 0 ? (
              <p className="text-xs text-slate-400">
                No price history entries recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Effective Date</th>
                      <th className="py-2 pr-4 text-right">Old Selling</th>
                      <th className="py-2 pr-4 text-right">New Selling</th>
                      <th className="py-2 pr-4 text-right">Old Cost</th>
                      <th className="py-2 pr-4 text-right">New Cost</th>
                      <th className="py-2 pr-4">Reason</th>
                      <th className="py-2">Updated By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {priceHistory.map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2.5 pr-4 font-mono font-medium text-slate-900">
                          {entry.effectiveDate}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-400">
                          {entry.oldSellingPrice !== null ? (
                            <MoneyDisplay
                              amount={entry.oldSellingPrice}
                              currency={entry.currency}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-semibold text-slate-900">
                          <MoneyDisplay
                            amount={entry.newSellingPrice}
                            currency={entry.currency}
                          />
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-400">
                          {entry.oldCostPrice !== null ? (
                            <MoneyDisplay
                              amount={entry.oldCostPrice}
                              currency={entry.currency}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-700">
                          <MoneyDisplay
                            amount={entry.newCostPrice}
                            currency={entry.currency}
                          />
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">
                          {entry.reason ?? "—"}
                        </td>
                        <td className="py-2.5 text-slate-500">
                          {entry.changedByName ?? "System"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

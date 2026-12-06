"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { createProductAction } from "@/actions/product.actions";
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
import { calculateDocumentTotals } from "@/lib/decimal/money";
import type { ActionResult } from "@/lib/errors/action-result";
import type {
  CustomerContact,
  CustomerListItem,
  DiscountType,
  ProductCatalogItem,
  QuotationDetailData,
  TaxCalculationMode,
  TaxRate,
} from "@/types/domain";

interface LineDraft {
  productId: string;
  quantity: string;
  unitPrice: string;
  discountType: DiscountType;
  discountValue: string;
  taxRateId: string;
  descriptionOverride: string;
  notes: string;
}

export interface QuotationEditorProps {
  customers: CustomerListItem[];
  contacts: CustomerContact[];
  products: ProductCatalogItem[];
  taxRates: TaxRate[];
  defaultTaxRateId: string | null;
  taxCalculationMode: TaxCalculationMode;
  defaultPaymentTermsDays: number;
  currency: string;
  initialDetail?: QuotationDetailData;
  lockCustomer?: boolean;
  submitLabel: string;
  onSubmitPayload: (payload: unknown) => Promise<ActionResult<unknown>>;
  onSuccess?: (result: ActionResult<unknown>) => void;
  onCancel?: () => void;
}

export function QuotationEditor({
  customers,
  contacts,
  products,
  taxRates,
  defaultTaxRateId,
  taxCalculationMode,
  defaultPaymentTermsDays,
  currency,
  initialDetail,
  lockCustomer = false,
  submitLabel,
  onSubmitPayload,
  onSuccess,
  onCancel,
}: QuotationEditorProps) {
  const [catalogProducts, setCatalogProducts] =
    useState<ProductCatalogItem[]>(products);
  const activeCustomers = customers.filter(
    (c) => !c.archivedAt || c.id === initialDetail?.quotation.customerId,
  );
  const activeProducts = catalogProducts.filter(
    (p) => p.isActive && !p.archivedAt,
  );
  const activeTaxRates = taxRates.filter((t) => t.isActive);

  const firstCustomer = activeCustomers[0];
  const initialCustomerId =
    initialDetail?.quotation.customerId ?? firstCustomer?.id ?? "";

  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [customerContactId, setCustomerContactId] = useState(
    initialDetail?.quotation.customerContactId ??
      firstCustomer?.primaryContact?.id ??
      "",
  );
  const [quotationDate, setQuotationDate] = useState(
    () =>
      initialDetail?.quotation.quotationDate ??
      new Date().toISOString().slice(0, 10),
  );
  const [validUntil, setValidUntil] = useState(() => {
    if (initialDetail?.quotation.validUntil) {
      return initialDetail.quotation.validUntil;
    }
    const future = new Date();
    future.setUTCDate(future.getUTCDate() + 14);
    return future.toISOString().slice(0, 10);
  });
  const [paymentTermsDays, setPaymentTermsDays] = useState(
    initialDetail?.quotation.paymentTermsDays ??
      firstCustomer?.defaultPaymentTermsDays ??
      defaultPaymentTermsDays,
  );
  const [paymentTermsLabel, setPaymentTermsLabel] = useState(
    initialDetail?.quotation.paymentTermsLabel ??
      firstCustomer?.paymentTermsLabel ??
      `NET ${defaultPaymentTermsDays}`,
  );
  const [headerDiscountType, setHeaderDiscountType] = useState<DiscountType>(
    initialDetail?.quotation.discountType ?? "none",
  );
  const [headerDiscountValue, setHeaderDiscountValue] = useState(
    initialDetail?.quotation.discountValue ?? "0",
  );
  const [termsAndConditions, setTermsAndConditions] = useState(
    initialDetail?.quotation.termsAndConditions ??
      "1. Price excludes shipping unless specified.\n2. Delivery schedule confirmed upon Customer PO.",
  );
  const [notes, setNotes] = useState(initialDetail?.quotation.notes ?? "");

  function makeBlankLine(productId = ""): LineDraft {
    const prod = activeProducts.find((p) => p.id === productId);
    const cust = activeCustomers.find((c) => c.id === customerId);
    const isTaxExemptCustomer =
      cust?.taxStatus === "exempt" || cust?.taxStatus === "export";
    const resolvedTax =
      prod?.taxCategory === "taxable" && !isTaxExemptCustomer
        ? (prod.defaultTaxRateId ?? defaultTaxRateId ?? "")
        : "";

    return {
      productId,
      quantity: "1",
      unitPrice: prod?.currentPrice?.sellingPrice ?? "0",
      discountType: "none",
      discountValue: "0",
      taxRateId: resolvedTax,
      descriptionOverride: prod?.description ?? "",
      notes: "",
    };
  }

  const [lines, setLines] = useState<LineDraft[]>(() => {
    if (initialDetail && initialDetail.items.length > 0) {
      return initialDetail.items.map((item) => ({
        productId: item.productId ?? "",
        quantity: String(Number(item.quantity)),
        unitPrice: item.unitPrice,
        discountType: item.discountType,
        discountValue: item.discountValue,
        taxRateId: item.taxRateId ?? "",
        descriptionOverride: item.descriptionSnapshot ?? "",
        notes: item.notes ?? "",
      }));
    }
    return [makeBlankLine(activeProducts[0]?.id ?? "")];
  });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [quickProductOpen, setQuickProductOpen] = useState(false);
  const [quickProductSaving, setQuickProductSaving] = useState(false);
  const [quickProductError, setQuickProductError] = useState<string | null>(
    null,
  );
  const [qpSku, setQpSku] = useState("");
  const [qpName, setQpName] = useState("");
  const [qpItemType, setQpItemType] = useState<"goods" | "service">("goods");
  const [qpUnit, setQpUnit] = useState("unit");
  const [qpSellingPrice, setQpSellingPrice] = useState("0");
  const [qpCostPrice, setQpCostPrice] = useState("0");

  const customerContacts = useMemo(
    () =>
      contacts.filter((c) => c.customerId === customerId && c.isActive),
    [contacts, customerId],
  );

  function handleCustomerChange(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    const cust = activeCustomers.find((c) => c.id === nextCustomerId);
    if (cust) {
      setPaymentTermsDays(cust.defaultPaymentTermsDays);
      setPaymentTermsLabel(cust.paymentTermsLabel);
      setCustomerContactId(cust.primaryContact?.id ?? "");
    } else {
      setCustomerContactId("");
    }
  }

  function handleProductSelect(index: number, nextProductId: string) {
    const prod = activeProducts.find((p) => p.id === nextProductId);
    const cust = activeCustomers.find((c) => c.id === customerId);
    const isTaxExemptCustomer =
      cust?.taxStatus === "exempt" || cust?.taxStatus === "export";

    setLines((prev) =>
      prev.map((line, idx) => {
        if (idx !== index) return line;
        if (!prod) return { ...line, productId: "" };
        return {
          ...line,
          productId: prod.id,
          unitPrice: prod.currentPrice?.sellingPrice ?? "0",
          taxRateId:
            prod.taxCategory === "taxable" && !isTaxExemptCustomer
              ? (prod.defaultTaxRateId ?? defaultTaxRateId ?? "")
              : "",
          descriptionOverride: prod.description ?? "",
        };
      }),
    );
  }

  const preview = useMemo(() => {
    try {
      const defaultHeaderRate =
        activeTaxRates.find((t) => t.id === defaultTaxRateId)?.ratePercent ??
        "0";
      const calcLines = lines.map((line) => {
        const rate =
          activeTaxRates.find((t) => t.id === line.taxRateId)?.ratePercent ??
          "0";
        return {
          quantity: Number(line.quantity) > 0 ? line.quantity : "1",
          unitPrice: Number(line.unitPrice) >= 0 ? line.unitPrice : "0",
          discountType: line.discountType,
          discountValue: line.discountValue || "0",
          taxRatePercent: rate,
        };
      });
      return {
        totals: calculateDocumentTotals(calcLines, {
          headerDiscountType,
          headerDiscountValue: headerDiscountValue || "0",
          taxCalculationMode,
          headerTaxRatePercent: defaultHeaderRate,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        totals: null,
        error: err instanceof Error ? err.message : "Invalid line values",
      };
    }
  }, [
    lines,
    activeTaxRates,
    defaultTaxRateId,
    headerDiscountType,
    headerDiscountValue,
    taxCalculationMode,
  ]);

  async function handleQuickCreateProduct() {
    setQuickProductError(null);
    if (!qpSku.trim() || !qpName.trim()) {
      setQuickProductError("SKU dan Nama Produk/Jasa wajib diisi.");
      return;
    }
    setQuickProductSaving(true);
    try {
      const res = await createProductAction({
        sku: qpSku.trim().toUpperCase(),
        name: qpName.trim(),
        itemType: qpItemType,
        unit: qpUnit.trim() || "unit",
        taxCategory: "taxable",
        defaultTaxRateId: defaultTaxRateId || null,
        currency,
        costPrice: Number(qpCostPrice) || 0,
        sellingPrice: Number(qpSellingPrice) || 0,
        isActive: true,
      });
      if (!res.ok || !res.data?.product) {
        setQuickProductError(res.error ?? "Gagal menambahkan produk.");
        return;
      }
      const createdProduct = res.data.product;
      setCatalogProducts((prev) => [...prev, createdProduct]);
      const emptyIdx = lines.findIndex((l) => !l.productId);
      const newLine: LineDraft = {
        productId: createdProduct.id,
        quantity: "1",
        unitPrice:
          createdProduct.currentPrice?.sellingPrice ??
          String(Number(qpSellingPrice) || 0),
        discountType: "none",
        discountValue: "0",
        taxRateId: createdProduct.defaultTaxRateId ?? defaultTaxRateId ?? "",
        descriptionOverride: "",
        notes: "",
      };
      if (emptyIdx >= 0) {
        setLines((prev) =>
          prev.map((l, idx) => (idx === emptyIdx ? newLine : l)),
        );
      } else {
        setLines((prev) => [...prev, newLine]);
      }
      setQpSku("");
      setQpName("");
      setQpSellingPrice("0");
      setQpCostPrice("0");
      setQuickProductOpen(false);
    } finally {
      setQuickProductSaving(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    startTransition(async () => {
      const payload = {
        ...(initialDetail ? { id: initialDetail.quotation.id } : {}),
        customerId,
        customerContactId: customerContactId || null,
        quotationDate,
        validUntil,
        paymentTermsLabel,
        paymentTermsDays: Number(paymentTermsDays) || 0,
        currency,
        headerDiscountType,
        headerDiscountValue: Number(headerDiscountValue) || 0,
        termsAndConditions,
        notes,
        items: lines.map((l) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          unitPrice: Number(l.unitPrice),
          discountType: l.discountType,
          discountValue: Number(l.discountValue) || 0,
          taxRateId: l.taxRateId || null,
          descriptionOverride: l.descriptionOverride || null,
          notes: l.notes || null,
        })),
      };

      const res = await onSubmitPayload(payload);
      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to save quotation.");
        return;
      }
      onSuccess?.(res);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {initialDetail
            ? `Edit Quotation ${initialDetail.quotation.quotationNumber}`
            : "Create Quotation"}
        </CardTitle>
        <CardDescription>
          Selecting customer &amp; products automatically snapshots corporate
          terms, unit costs, and configurable tax rates.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Customer *</Label>
              <Select
                required
                disabled={lockCustomer || isPending}
                value={customerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
              >
                <option value="">Select customer...</option>
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName} ({c.customerCode})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Customer PIC</Label>
              <Select
                disabled={isPending}
                value={customerContactId}
                onChange={(e) => setCustomerContactId(e.target.value)}
              >
                <option value="">No specific PIC</option>
                {customerContacts.map((pic) => (
                  <option key={pic.id} value={pic.id}>
                    {pic.name}
                    {pic.position ? ` — ${pic.position}` : ""}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Terms (Days)</Label>
                <Input
                  type="number"
                  min={0}
                  max={365}
                  value={paymentTermsDays}
                  onChange={(e) => {
                    const days = Number(e.target.value) || 0;
                    setPaymentTermsDays(days);
                    setPaymentTermsLabel(days === 0 ? "COD" : `NET ${days}`);
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Terms Label</Label>
                <Input
                  value={paymentTermsLabel}
                  onChange={(e) => setPaymentTermsLabel(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label>Quotation Date *</Label>
              <Input
                type="date"
                required
                value={quotationDate}
                onChange={(e) => setQuotationDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Valid Until *</Label>
              <Input
                type="date"
                required
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Header Discount Type</Label>
              <Select
                value={headerDiscountType}
                onChange={(e) =>
                  setHeaderDiscountType(e.target.value as DiscountType)
                }
              >
                <option value="none">None</option>
                <option value="percentage">Percentage (%)</option>
                <option value="fixed_amount">Fixed ({currency})</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Header Discount Value</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                disabled={headerDiscountType === "none"}
                value={headerDiscountValue}
                onChange={(e) => setHeaderDiscountValue(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Line Items ({lines.length})
              </h4>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setQuickProductError(null);
                    setQuickProductOpen((v) => !v);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Produk Baru
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLines((prev) => [...prev, makeBlankLine("")])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Item
                </Button>
              </div>
            </div>

            {quickProductOpen ? (
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-slate-900">
                    Tambah Produk / Jasa Baru ke Katalog
                  </p>
                  <button
                    type="button"
                    onClick={() => setQuickProductOpen(false)}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    Tutup
                  </button>
                </div>
                {quickProductError ? (
                  <Alert variant="destructive" className="py-2 text-xs">
                    {quickProductError}
                  </Alert>
                ) : null}
                <div className="grid gap-2.5 sm:grid-cols-6">
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs">SKU *</Label>
                    <Input
                      value={qpSku}
                      onChange={(e) => setQpSku(e.target.value)}
                      placeholder="mis. SVC-IT-001"
                      className="h-8 bg-white font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-4">
                    <Label className="text-xs">Nama Produk / Jasa *</Label>
                    <Input
                      value={qpName}
                      onChange={(e) => setQpName(e.target.value)}
                      placeholder="mis. Jasa Maintenance Server / Kabel UTP Cat6"
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs">Tipe</Label>
                    <Select
                      value={qpItemType}
                      onChange={(e) =>
                        setQpItemType(e.target.value as "goods" | "service")
                      }
                      className="h-8 bg-white text-xs"
                    >
                      <option value="goods">Barang (Goods)</option>
                      <option value="service">Jasa (Service)</option>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Satuan</Label>
                    <Input
                      value={qpUnit}
                      onChange={(e) => setQpUnit(e.target.value)}
                      placeholder="unit / pcs / paket"
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs">Harga Jual ({currency}) *</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={qpSellingPrice}
                      onChange={(e) => setQpSellingPrice(e.target.value)}
                      className="h-8 bg-white font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Modal (HPP)</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={qpCostPrice}
                      onChange={(e) => setQpCostPrice(e.target.value)}
                      className="h-8 bg-white font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setQuickProductOpen(false)}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={quickProductSaving}
                    onClick={handleQuickCreateProduct}
                  >
                    {quickProductSaving
                      ? "Menyimpan..."
                      : "Simpan & Pilih ke Baris"}
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="space-y-3">
              {lines.map((line, idx) => {
                const lineTotals = preview.totals?.lines[idx];
                return (
                  <div
                    key={`qt-line-${idx}`}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                  >
                    <div className="grid gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-4">
                        <Label className="mb-1 block">Product / Service *</Label>
                        <Select
                          required
                          value={line.productId}
                          onChange={(e) =>
                            handleProductSelect(idx, e.target.value)
                          }
                        >
                          <option value="">Choose item...</option>
                          {activeProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              [{p.sku}] {p.name}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="sm:col-span-2">
                        <Label className="mb-1 block">Qty *</Label>
                        <Input
                          type="number"
                          min="0.0001"
                          step="any"
                          required
                          value={line.quantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, quantity: e.target.value } : l,
                              ),
                            )
                          }
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <Label className="mb-1 block">Unit Price</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          value={line.unitPrice}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? { ...l, unitPrice: e.target.value }
                                  : l,
                              ),
                            )
                          }
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <Label className="mb-1 block">Tax Rate</Label>
                        <Select
                          value={line.taxRateId}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? { ...l, taxRateId: e.target.value }
                                  : l,
                              ),
                            )
                          }
                        >
                          <option value="">0% (None)</option>
                          {activeTaxRates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.code} ({Number(t.ratePercent).toFixed(1)}%)
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="flex items-end justify-between sm:col-span-2">
                        <div className="text-right text-xs">
                          <span className="block text-slate-400">Line Total</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {lineTotals ? (
                              <MoneyDisplay
                                amount={lineTotals.lineTotal}
                                currency={currency}
                              />
                            ) : (
                              "—"
                            )}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={lines.length <= 1}
                          onClick={() =>
                            setLines((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 className="h-4 w-4 text-rose-600" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-3">
                        <Select
                          value={line.discountType}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? {
                                      ...l,
                                      discountType: e.target
                                        .value as DiscountType,
                                    }
                                  : l,
                              ),
                            )
                          }
                        >
                          <option value="none">No Line Discount</option>
                          <option value="percentage">Line Disc (%)</option>
                          <option value="fixed_amount">
                            Line Disc ({currency})
                          </option>
                        </Select>
                      </div>
                      <div className="sm:col-span-2">
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={line.discountType === "none"}
                          placeholder="Disc value"
                          value={line.discountValue}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? { ...l, discountValue: e.target.value }
                                  : l,
                              ),
                            )
                          }
                        />
                      </div>
                      <div className="sm:col-span-7">
                        <Input
                          placeholder="Specification / description snapshot"
                          value={line.descriptionOverride}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? {
                                      ...l,
                                      descriptionOverride: e.target.value,
                                    }
                                  : l,
                              ),
                            )
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid gap-6 border-t border-slate-200 pt-4 sm:grid-cols-2">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Terms &amp; Conditions</Label>
                <textarea
                  rows={3}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  value={termsAndConditions}
                  onChange={(e) => setTermsAndConditions(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Internal / Customer Notes</Label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional reference notes"
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              {preview.error ? (
                <p className="text-xs text-rose-600">{preview.error}</p>
              ) : preview.totals ? (
                <div className="space-y-2">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <MoneyDisplay
                      amount={preview.totals.subtotal}
                      currency={currency}
                    />
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Discount Total</span>
                    <span>
                      -
                      <MoneyDisplay
                        amount={preview.totals.discountTotal}
                        currency={currency}
                      />
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tax Base (DPP)</span>
                    <MoneyDisplay
                      amount={preview.totals.taxBase}
                      currency={currency}
                    />
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tax Total (PPN)</span>
                    <MoneyDisplay
                      amount={preview.totals.taxTotal}
                      currency={currency}
                    />
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                    <span>Grand Total</span>
                    <MoneyDisplay
                      amount={preview.totals.grandTotal}
                      currency={currency}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            {onCancel ? (
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
            ) : null}
            <Button
              type="submit"
              disabled={isPending || Boolean(preview.error)}
            >
              {isPending ? "Saving..." : submitLabel}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

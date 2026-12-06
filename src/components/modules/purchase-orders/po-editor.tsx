"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { uploadPurchaseOrderDocumentAction } from "@/actions/purchase-order.actions";
import { MoneyDisplay } from "@/components/shared/money-display";
import { QuickProductPanel } from "@/components/shared/quick-product-panel";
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
  PurchaseOrderDetailData,
  TaxCalculationMode,
  TaxRate,
} from "@/types/domain";

interface PoLineDraft {
  productId: string;
  quantity: string;
  unitPrice: string;
  discountType: DiscountType;
  discountValue: string;
  taxRateId: string;
  descriptionOverride: string;
  notes: string;
}

export interface PoEditorProps {
  customers: CustomerListItem[];
  contacts: CustomerContact[];
  products: ProductCatalogItem[];
  taxRates: TaxRate[];
  defaultTaxRateId: string | null;
  taxCalculationMode: TaxCalculationMode;
  defaultPaymentTermsDays: number;
  currency: string;
  initialDetail?: PurchaseOrderDetailData;
  submitLabel: string;
  onSubmitPayload: (payload: unknown) => Promise<ActionResult<unknown>>;
  onSuccess?: (result: ActionResult<unknown>) => void;
  onCancel?: () => void;
}

export function PoEditor({
  customers,
  contacts,
  products,
  taxRates,
  defaultTaxRateId,
  taxCalculationMode,
  defaultPaymentTermsDays,
  currency,
  initialDetail,
  submitLabel,
  onSubmitPayload,
  onSuccess,
  onCancel,
}: PoEditorProps) {
  const [catalogProducts, setCatalogProducts] =
    useState<ProductCatalogItem[]>(products);
  const activeCustomers = customers.filter(
    (c) => !c.archivedAt || c.id === initialDetail?.purchaseOrder.customerId,
  );
  const activeProducts = catalogProducts.filter(
    (p) => p.isActive && !p.archivedAt,
  );
  const [quickProductOpen, setQuickProductOpen] = useState(false);
  const activeTaxRates = taxRates.filter((t) => t.isActive);

  const firstCustomer = activeCustomers[0];
  const initialCustomerId =
    initialDetail?.purchaseOrder.customerId ?? firstCustomer?.id ?? "";

  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [customerContactId, setCustomerContactId] = useState(
    initialDetail?.purchaseOrder.customerContactId ??
      firstCustomer?.primaryContact?.id ??
      "",
  );
  const [externalPoNumber, setExternalPoNumber] = useState(
    initialDetail?.purchaseOrder.externalPoNumber ?? "",
  );
  const [poDate, setPoDate] = useState(
    () =>
      initialDetail?.purchaseOrder.poDate ??
      new Date().toISOString().slice(0, 10),
  );
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(
    initialDetail?.purchaseOrder.expectedDeliveryDate ?? "",
  );
  const [shippingAddress, setShippingAddress] = useState(
    initialDetail?.purchaseOrder.shippingAddress ??
      firstCustomer?.shippingAddress ??
      firstCustomer?.address ??
      "",
  );
  const [billingAddress, setBillingAddress] = useState(
    initialDetail?.purchaseOrder.billingAddress ??
      firstCustomer?.billingAddress ??
      firstCustomer?.address ??
      "",
  );
  const [paymentTermsDays, setPaymentTermsDays] = useState(
    initialDetail?.purchaseOrder.paymentTermsDays ??
      firstCustomer?.defaultPaymentTermsDays ??
      defaultPaymentTermsDays,
  );
  const [paymentTermsLabel, setPaymentTermsLabel] = useState(
    initialDetail?.purchaseOrder.paymentTermsLabel ??
      firstCustomer?.paymentTermsLabel ??
      `NET ${defaultPaymentTermsDays}`,
  );
  const [headerDiscountType, setHeaderDiscountType] = useState<DiscountType>(
    initialDetail?.purchaseOrder.discountType ?? "none",
  );
  const [headerDiscountValue, setHeaderDiscountValue] = useState(
    initialDetail?.purchaseOrder.discountValue ?? "0",
  );
  const [notes, setNotes] = useState(initialDetail?.purchaseOrder.notes ?? "");
  const [poFile, setPoFile] = useState<File | null>(null);

  function makeBlankLine(productId = ""): PoLineDraft {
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

  const [lines, setLines] = useState<PoLineDraft[]>(() => {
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

  const customerContacts = useMemo(
    () => contacts.filter((c) => c.customerId === customerId && c.isActive),
    [contacts, customerId],
  );

  function handleCustomerChange(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    const cust = activeCustomers.find((c) => c.id === nextCustomerId);
    if (cust) {
      setPaymentTermsDays(cust.defaultPaymentTermsDays);
      setPaymentTermsLabel(cust.paymentTermsLabel);
      setCustomerContactId(cust.primaryContact?.id ?? "");
      setShippingAddress(cust.shippingAddress ?? cust.address);
      setBillingAddress(cust.billingAddress ?? cust.address);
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    startTransition(async () => {
      const payload = {
        ...(initialDetail ? { id: initialDetail.purchaseOrder.id } : {}),
        externalPoNumber: externalPoNumber || null,
        customerId,
        customerContactId: customerContactId || null,
        poDate,
        expectedDeliveryDate: expectedDeliveryDate || null,
        shippingAddress,
        billingAddress: billingAddress || null,
        paymentTermsLabel,
        paymentTermsDays: Number(paymentTermsDays) || 0,
        currency,
        headerDiscountType,
        headerDiscountValue: Number(headerDiscountValue) || 0,
        notes: notes || null,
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
        setErrorMsg(res.error ?? "Failed to save Customer PO.");
        return;
      }

      const poId =
        initialDetail?.purchaseOrder.id ??
        (res.data as { id?: string } | undefined)?.id;

      if (poFile && poId) {
        const fd = new FormData();
        fd.append("file", poFile);
        fd.append("notes", "Customer PO Source Document");
        const uploadRes = await uploadPurchaseOrderDocumentAction(poId, fd);
        if (!uploadRes.ok) {
          setErrorMsg(
            `PO saved, but PDF attachment failed: ${uploadRes.error}`,
          );
        }
      }

      onSuccess?.(res);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {initialDetail
            ? `Edit Customer PO ${initialDetail.purchaseOrder.poNumber}`
            : "Record Manual Customer PO"}
        </CardTitle>
        <CardDescription>
          Customer PO anchors all downstream Sales Orders, Surat Jalan, BAST,
          Invoices, and Payments.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Customer *</Label>
              <Select
                required
                disabled={isPending}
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
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Nomor PO Customer (Sesuai Dokumen PO)</Label>
              <Input
                placeholder="mis. PO/ABC/XII/2026/088"
                value={externalPoNumber}
                onChange={(e) => setExternalPoNumber(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label>PO Date *</Label>
              <Input
                type="date"
                required
                value={poDate}
                onChange={(e) => setPoDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Expected Delivery</Label>
              <Input
                type="date"
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              />
            </div>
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Shipping Address *</Label>
              <Input
                required
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Billing Address</Label>
              <Input
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
              />
            </div>
          </div>

          {!initialDetail ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Upload Customer PO PDF / Scan (Optional)</Label>
                <Input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setPoFile(e.target.files?.[0] ?? null)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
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
                  <Label>Discount Value</Label>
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
            </div>
          ) : null}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-900">
                PO Line Items ({lines.length})
              </h4>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setQuickProductOpen((v) => !v)}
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
              <QuickProductPanel
                currency={currency}
                defaultTaxRateId={defaultTaxRateId}
                onClose={() => setQuickProductOpen(false)}
                onCreated={(createdProduct, fallbackPrice) => {
                  setCatalogProducts((prev) => [...prev, createdProduct]);
                  const emptyIdx = lines.findIndex((l) => !l.productId);
                  const newLine: PoLineDraft = {
                    productId: createdProduct.id,
                    quantity: "1",
                    unitPrice:
                      createdProduct.currentPrice?.sellingPrice ??
                      String(fallbackPrice),
                    discountType: "none",
                    discountValue: "0",
                    taxRateId:
                      createdProduct.defaultTaxRateId ?? defaultTaxRateId ?? "",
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
                  setQuickProductOpen(false);
                }}
              />
            ) : null}

            {lines.map((line, idx) => {
              const lineTotals = preview.totals?.lines[idx];
              return (
                <div
                  key={`po-line-${idx}`}
                  className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3"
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
                              i === idx
                                ? { ...l, quantity: e.target.value }
                                : l,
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
                        <span className="block text-slate-400">Total</span>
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
                </div>
              );
            })}
          </div>

          <div className="grid gap-6 border-t border-slate-200 pt-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>PO Notes</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Customer delivery instructions or references"
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              {preview.error ? (
                <p className="text-xs text-rose-600">{preview.error}</p>
              ) : preview.totals ? (
                <div className="space-y-1.5">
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
                    <span>PO Value</span>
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

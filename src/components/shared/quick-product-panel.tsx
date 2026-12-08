"use client";

import { useState } from "react";
import { createProductAction } from "@/actions/product.actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ProductCatalogItem } from "@/types/domain";

interface QuickProductPanelProps {
  currency: string;
  defaultTaxRateId: string | null;
  onCreated: (product: ProductCatalogItem, sellingPrice: number) => void;
  onClose: () => void;
}

/**
 * Inline quick-create product/service form shared by Quotation and Customer PO builders.
 */
export function QuickProductPanel({
  currency,
  defaultTaxRateId,
  onCreated,
  onClose,
}: QuickProductPanelProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [itemType, setItemType] = useState<"goods" | "service">("goods");
  const [unit, setUnit] = useState("unit");
  const [sellingPrice, setSellingPrice] = useState("0");
  const [costPrice, setCostPrice] = useState("0");

  async function handleSave() {
    setError(null);
    if (!name.trim()) {
      setError("Nama Produk/Jasa wajib diisi.");
      return;
    }
    setSaving(true);
    try {
      const parsedSell = Number(sellingPrice) || 0;
      const res = await createProductAction({
        sku: sku.trim() ? sku.trim().toUpperCase() : null,
        name: name.trim(),
        itemType,
        unit: unit.trim() || "unit",
        taxCategory: "taxable",
        defaultTaxRateId: defaultTaxRateId || null,
        currency,
        costPrice: Number(costPrice) || 0,
        sellingPrice: parsedSell,
        isActive: true,
      });
      if (!res.ok || !res.data?.product) {
        setError(res.error ?? "Gagal menambahkan produk.");
        return;
      }
      onCreated(res.data.product, parsedSell);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3 text-xs">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-slate-900">
          Tambah Produk / Jasa Baru ke Katalog
        </p>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-500 hover:text-slate-800"
        >
          Tutup
        </button>
      </div>
      {error ? (
        <Alert variant="destructive" className="py-2 text-xs">
          {error}
        </Alert>
      ) : null}
      <div className="grid gap-2.5 sm:grid-cols-6">
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs">SKU (Kosongkan = Otomatis)</Label>
          <Input
            value={sku}
            onChange={(e) => setSku(e.target.value.toUpperCase())}
            placeholder="Auto (PRD-0001 / SVC-0001)"
            className="h-8 bg-white font-mono text-xs"
          />
        </div>
        <div className="space-y-1 sm:col-span-4">
          <Label className="text-xs">Nama Produk / Jasa *</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="mis. Jasa Maintenance Server / Kabel UTP Cat6"
            className="h-8 bg-white text-xs"
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs">Tipe</Label>
          <Select
            value={itemType}
            onChange={(e) =>
              setItemType(e.target.value as "goods" | "service")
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
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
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
            value={sellingPrice}
            onChange={(e) => setSellingPrice(e.target.value)}
            className="h-8 bg-white font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Modal (HPP)</Label>
          <Input
            type="number"
            min={0}
            step="0.01"
            value={costPrice}
            onChange={(e) => setCostPrice(e.target.value)}
            className="h-8 bg-white font-mono text-xs"
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          Batal
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saving}
          onClick={handleSave}
        >
          {saving ? "Menyimpan..." : "Simpan & Pilih ke Baris"}
        </Button>
      </div>
    </div>
  );
}

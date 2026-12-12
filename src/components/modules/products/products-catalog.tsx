"use client";

import {
  Archive,
  Check,
  FolderTree,
  Package,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  createProductAction,
  createProductCategoryAction,
  deleteProductCategoryAction,
  updateProductCategoryAction,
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
  ProductCatalogItem,
  ProductCategory,
  ProductItemType,
  ProductTaxCategory,
  TaxRate,
} from "@/types/domain";

export function ProductsCatalog({
  products,
  categories,
  taxRates,
  defaultTaxRateId,
  currency,
  canManagePrices,
  showPricing,
}: {
  products: ProductCatalogItem[];
  categories: ProductCategory[];
  taxRates: TaxRate[];
  defaultTaxRateId: string | null;
  currency: string;
  canManagePrices: boolean;
  showPricing: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<"none" | "product" | "category">("none");
  const [feedback, setFeedback] = useState<ActionResult<unknown> | null>(null);
  const [isPending, startTransition] = useTransition();

  const todayIso = new Date().toISOString().slice(0, 10);

  const [catForm, setCatForm] = useState({
    code: "",
    name: "",
    description: "",
  });
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatForm, setEditingCatForm] = useState({
    code: "",
    name: "",
    description: "",
  });

  const [prodForm, setProdForm] = useState({
    sku: "",
    name: "",
    categoryId: "",
    brand: "",
    unit: "unit",
    itemType: "goods" as ProductItemType,
    taxCategory: "taxable" as ProductTaxCategory,
    defaultTaxRateId: defaultTaxRateId ?? "",
    description: "",
    costPrice: "0",
    sellingPrice: "0",
    effectiveDate: todayIso,
    initialPriceReason: "Initial catalog price",
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((item) => {
      if (!showArchived && item.archivedAt) return false;
      if (categoryFilter !== "all" && item.categoryId !== categoryFilter) {
        return false;
      }
      if (typeFilter !== "all" && item.itemType !== typeFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.brand ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, typeFilter, showArchived]);

  function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createProductCategoryAction(catForm);
      setFeedback(res);
      if (res.ok) {
        setCatForm({ code: "", name: "", description: "" });
        setPanel("none");
        router.refresh();
      }
    });
  }

  function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createProductAction({
        ...prodForm,
        currency,
      });
      setFeedback(res);
      if (res.ok && res.data?.id) {
        setPanel("none");
        router.push(`/products/${res.data.id}` as "/products");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {showPricing ? "Products & Price List" : "Product Catalog"}
            </h1>
            <Badge variant="secondary">{filtered.length} items</Badge>
            {!showPricing ? (
              <Badge variant="warning">Warehouse View (Prices Hidden)</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {showPricing
              ? "Master SKU catalog, cost & selling prices, and immutable price history. Historical transactions retain their original price snapshots."
              : "Operational SKU catalog showing unit specifications and product categories."}
          </p>
        </div>

        {canManagePrices ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFeedback(null);
                setPanel(panel === "category" ? "none" : "category");
              }}
            >
              <FolderTree className="h-4 w-4" />
              {panel === "category" ? "Close Categories" : "Categories"}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setFeedback(null);
                setPanel(panel === "product" ? "none" : "product");
              }}
            >
              <Plus className="h-4 w-4" />
              {panel === "product" ? "Close Form" : "New Product"}
            </Button>
          </div>
        ) : null}
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "destructive"}>
          {feedback.ok ? feedback.message : feedback.error}
        </Alert>
      ) : null}

      {panel === "category" && canManagePrices ? (
        <Card>
          <CardHeader>
            <CardTitle>Manage Product Categories</CardTitle>
            <CardDescription>
              Create, rename, or remove product categories. Categories still used
              by products cannot be deleted.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={handleCreateCategory}
              className="grid gap-3 sm:grid-cols-4"
            >
              <Input
                required
                placeholder="Code (e.g. IT-HW)"
                value={catForm.code}
                onChange={(e) =>
                  setCatForm({
                    ...catForm,
                    code: e.target.value.toUpperCase(),
                  })
                }
              />
              <Input
                required
                placeholder="Category Name"
                value={catForm.name}
                onChange={(e) =>
                  setCatForm({ ...catForm, name: e.target.value })
                }
              />
              <Input
                placeholder="Description (optional)"
                value={catForm.description}
                onChange={(e) =>
                  setCatForm({ ...catForm, description: e.target.value })
                }
              />
              <Button type="submit" disabled={isPending}>
                {isPending ? "Saving..." : "Add Category"}
              </Button>
            </form>

            {categories.length > 0 ? (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    {editingCatId === cat.id ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <Input
                          value={editingCatForm.code}
                          onChange={(e) =>
                            setEditingCatForm({
                              ...editingCatForm,
                              code: e.target.value.toUpperCase(),
                            })
                          }
                          placeholder="Code"
                          className="h-8 w-28 font-mono text-xs"
                          disabled={isPending}
                        />
                        <Input
                          value={editingCatForm.name}
                          onChange={(e) =>
                            setEditingCatForm({
                              ...editingCatForm,
                              name: e.target.value,
                            })
                          }
                          placeholder="Category Name"
                          className="h-8 w-44 text-xs"
                          disabled={isPending}
                        />
                        <Input
                          value={editingCatForm.description}
                          onChange={(e) =>
                            setEditingCatForm({
                              ...editingCatForm,
                              description: e.target.value,
                            })
                          }
                          placeholder="Description (optional)"
                          className="h-8 w-48 text-xs"
                          disabled={isPending}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            isPending ||
                            !editingCatForm.code.trim() ||
                            !editingCatForm.name.trim()
                          }
                          onClick={() => {
                            startTransition(async () => {
                              const res = await updateProductCategoryAction({
                                id: cat.id,
                                code: editingCatForm.code.trim(),
                                name: editingCatForm.name.trim(),
                                description:
                                  editingCatForm.description.trim() || null,
                                isActive: cat.isActive,
                              });
                              setFeedback(res);
                              if (res.ok) {
                                setEditingCatId(null);
                                router.refresh();
                              }
                            });
                          }}
                          title="Simpan"
                        >
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() => setEditingCatId(null)}
                          title="Batal"
                        >
                          <X className="h-3.5 w-3.5 text-slate-500" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary" className="font-mono">
                            {cat.code}
                          </Badge>
                          <span className="font-medium text-slate-900">
                            {cat.name}
                          </span>
                          {cat.description ? (
                            <span className="text-xs text-slate-500">
                              · {cat.description}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => {
                              setEditingCatId(cat.id);
                              setEditingCatForm({
                                code: cat.code,
                                name: cat.name,
                                description: cat.description ?? "",
                              });
                            }}
                            title="Edit kategori"
                          >
                            <Pencil className="h-3.5 w-3.5 text-slate-600" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => {
                              if (
                                !window.confirm(
                                  `Hapus kategori "${cat.name}" (${cat.code})?`,
                                )
                              ) {
                                return;
                              }
                              startTransition(async () => {
                                const res = await deleteProductCategoryAction(
                                  cat.id,
                                );
                                setFeedback(res);
                                if (res.ok) {
                                  router.refresh();
                                }
                              });
                            }}
                            title="Hapus kategori"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {panel === "product" && canManagePrices ? (
        <Card>
          <CardHeader>
            <CardTitle>Register Product / Service &amp; Initial Price</CardTitle>
            <CardDescription>
              Initial cost and selling prices are immediately logged into
              immutable Price History.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateProduct} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>SKU (Auto if empty)</Label>
                  <Input
                    placeholder="Auto (PRD-0001 / SVC-0001)"
                    value={prodForm.sku}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        sku: e.target.value.toUpperCase(),
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Product / Service Name *</Label>
                  <Input
                    required
                    placeholder="Laptop Lenovo ThinkPad i5"
                    value={prodForm.name}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, name: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Brand</Label>
                  <Input
                    placeholder="Lenovo"
                    value={prodForm.brand}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, brand: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-5">
                <div className="space-y-1.5">
                  <Label>Category</Label>
                  <Select
                    value={prodForm.categoryId}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, categoryId: e.target.value })
                    }
                  >
                    <option value="">Uncategorized</option>
                    {categories
                      .filter((c) => c.isActive)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Item Type</Label>
                  <Select
                    value={prodForm.itemType}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        itemType: e.target.value as ProductItemType,
                      })
                    }
                  >
                    <option value="goods">Goods</option>
                    <option value="service">Service</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Unit *</Label>
                  <Input
                    required
                    placeholder="unit / pcs / ls"
                    value={prodForm.unit}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, unit: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Tax Category</Label>
                  <Select
                    value={prodForm.taxCategory}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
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
                    value={prodForm.defaultTaxRateId}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        defaultTaxRateId: e.target.value,
                      })
                    }
                  >
                    <option value="">Company Default</option>
                    {taxRates
                      .filter((t) => t.isActive)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({Number(t.ratePercent).toFixed(2)}%)
                        </option>
                      ))}
                  </Select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>Cost Price ({currency}) *</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={prodForm.costPrice}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, costPrice: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Selling Price ({currency}) *</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={prodForm.sellingPrice}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, sellingPrice: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Effective Date</Label>
                  <Input
                    type="date"
                    required
                    value={prodForm.effectiveDate}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        effectiveDate: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Initial Price Note</Label>
                  <Input
                    value={prodForm.initialPriceReason}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        initialPriceReason: e.target.value,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Specification / Description</Label>
                <Input
                  placeholder="Intel Core i5, 16GB RAM, 512GB SSD"
                  value={prodForm.description}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, description: e.target.value })
                  }
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPanel("none")}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending ? "Saving..." : "Create Product"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search SKU, product name, or brand..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Select
                className="w-44"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>

              <Select
                className="w-32"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="all">All Types</option>
                <option value="goods">Goods</option>
                <option value="service">Service</option>
              </Select>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                />
                Show Archived
              </label>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 py-12 text-center">
              <Package className="h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No products match your filter
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Create catalog items to standardize SKUs, units, tax categories,
                and price history.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">SKU &amp; Product</th>
                    <th className="py-2.5 pr-4">Category</th>
                    <th className="py-2.5 pr-4">Type / Unit</th>
                    {showPricing ? (
                      <>
                        <th className="py-2.5 pr-4">Tax</th>
                        <th className="py-2.5 pr-4 text-right">Cost Price</th>
                        <th className="py-2.5 pr-4 text-right">Selling Price</th>
                        <th className="py-2.5 pr-4 text-right">Margin</th>
                      </>
                    ) : null}
                    <th className="py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <Link
                          href={`/products/${item.id}`}
                          className="font-medium text-slate-900 hover:text-blue-600 hover:underline"
                        >
                          {item.name}
                        </Link>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono">{item.sku}</span>
                          {item.brand ? (
                            <>
                              <span>&middot;</span>
                              <span>{item.brand}</span>
                            </>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {item.categoryName ? (
                          <span className="inline-flex items-center gap-1">
                            <Tag className="h-3 w-3 text-slate-400" />
                            {item.categoryName}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        <span className="capitalize">{item.itemType}</span>{" "}
                        &middot; {item.unit}
                      </td>
                      {showPricing ? (
                        <>
                          <td className="py-3 pr-4 text-xs">
                            <Badge variant="secondary">
                              {item.taxCategory === "taxable"
                                ? item.defaultTaxRateName ?? "Taxable"
                                : item.taxCategory}
                            </Badge>
                          </td>
                          <td className="py-3 pr-4 text-right text-xs text-slate-600">
                            {item.currentPrice ? (
                              <MoneyDisplay
                                amount={item.currentPrice.costPrice}
                                currency={item.currentPrice.currency}
                              />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right text-xs font-semibold text-slate-900">
                            {item.currentPrice ? (
                              <MoneyDisplay
                                amount={item.currentPrice.sellingPrice}
                                currency={item.currentPrice.currency}
                              />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right font-mono text-xs text-emerald-700">
                            {item.grossMarginPercent !== null
                              ? `${item.grossMarginPercent}%`
                              : "—"}
                          </td>
                        </>
                      ) : null}
                      <td className="py-3 text-right">
                        {item.archivedAt ? (
                          <Badge variant="secondary">
                            <Archive className="mr-1 h-3 w-3" />
                            Archived
                          </Badge>
                        ) : (
                          <Badge variant={item.isActive ? "success" : "secondary"}>
                            {item.isActive ? "Active" : "Inactive"}
                          </Badge>
                        )}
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

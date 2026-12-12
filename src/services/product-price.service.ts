import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import { assertPermission, canViewPricing } from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import {
  DomainError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  productArchiveSchema,
  productCategoryCreateSchema,
  productCategoryUpdateSchema,
  productCreateSchema,
  productPriceUpdateSchema,
  productUpdateSchema,
} from "@/lib/validators/product";
import { recordAuditLog } from "@/services/audit.service";
import type {
  PriceHistoryEntry,
  ProductCatalogItem,
  ProductCategory,
  ProductDetailData,
  ProductItemType,
  ProductPriceRecord,
  ProductTaxCategory,
  TaxRate,
  TransactionLineItemSnapshot,
  UserSessionContext,
} from "@/types/domain";

interface RawCategoryRow {
  id: string;
  company_id: string;
  parent_id: string | null;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface RawProductRow {
  id: string;
  company_id: string;
  category_id: string | null;
  sku: string;
  name: string;
  brand: string | null;
  description: string | null;
  unit: string;
  item_type: ProductItemType;
  tax_category: ProductTaxCategory;
  default_tax_rate_id: string | null;
  is_active: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawPriceRow {
  id: string;
  company_id: string;
  product_id: string;
  currency: string;
  cost_price: string | number;
  selling_price: string | number;
  effective_from: string;
  effective_to: string | null;
  is_current: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

interface RawPriceHistoryRow {
  id: string;
  company_id: string;
  product_id: string;
  currency: string;
  old_cost_price: string | number | null;
  new_cost_price: string | number;
  old_selling_price: string | number | null;
  new_selling_price: string | number;
  effective_date: string;
  reason: string | null;
  changed_by: string | null;
  created_at: string;
}

interface RawTaxRateMiniRow {
  id: string;
  name: string;
  rate_percent: string | number;
}

function mapCategoryRow(row: RawCategoryRow): ProductCategory {
  return {
    id: row.id,
    companyId: row.company_id,
    parentId: row.parent_id,
    code: row.code,
    name: row.name,
    description: row.description,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPriceRow(row: RawPriceRow): ProductPriceRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    productId: row.product_id,
    currency: row.currency,
    costPrice: roundMoney(row.cost_price, "costPrice").toFixed(2),
    sellingPrice: roundMoney(row.selling_price, "sellingPrice").toFixed(2),
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    isCurrent: row.is_current,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPriceHistoryRow(
  row: RawPriceHistoryRow,
  userNameMap: Map<string, string>,
): PriceHistoryEntry {
  return {
    id: row.id,
    companyId: row.company_id,
    productId: row.product_id,
    currency: row.currency,
    oldCostPrice:
      row.old_cost_price !== null
        ? roundMoney(row.old_cost_price, "oldCostPrice").toFixed(2)
        : null,
    newCostPrice: roundMoney(row.new_cost_price, "newCostPrice").toFixed(2),
    oldSellingPrice:
      row.old_selling_price !== null
        ? roundMoney(row.old_selling_price, "oldSellingPrice").toFixed(2)
        : null,
    newSellingPrice: roundMoney(
      row.new_selling_price,
      "newSellingPrice",
    ).toFixed(2),
    effectiveDate: row.effective_date,
    reason: row.reason,
    changedBy: row.changed_by,
    changedByName: row.changed_by
      ? (userNameMap.get(row.changed_by) ?? null)
      : null,
    createdAt: row.created_at,
  };
}

/**
 * Computes exact gross margin amount and percentage from decimal cost and selling prices.
 */
export function computeGrossMargin(
  costPrice: string | number,
  sellingPrice: string | number,
): { marginAmount: string; marginPercent: string } {
  const cost = roundMoney(costPrice, "costPrice");
  const selling = roundMoney(sellingPrice, "sellingPrice");
  const marginAmount = selling.sub(cost);

  if (selling.isZero()) {
    return {
      marginAmount: marginAmount.toFixed(2),
      marginPercent: "0.00",
    };
  }

  const marginPercent = marginAmount
    .div(selling)
    .mul(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return {
    marginAmount: marginAmount.toFixed(2),
    marginPercent: marginPercent.toFixed(2),
  };
}

/**
 * Builds an immutable line-item snapshot from master product + current price + tax config.
 * Master price updates later will never alter saved transaction snapshots.
 */
export function buildProductLineSnapshot(
  product: Pick<
    ProductCatalogItem,
    | "id"
    | "sku"
    | "name"
    | "description"
    | "unit"
    | "itemType"
    | "taxCategory"
    | "defaultTaxRateId"
  >,
  price: Pick<ProductPriceRecord, "costPrice" | "sellingPrice">,
  taxRate?: Pick<TaxRate, "id" | "ratePercent"> | null,
): TransactionLineItemSnapshot {
  const isTaxable = product.taxCategory === "taxable";
  const resolvedTaxRate =
    isTaxable && taxRate
      ? toDecimal(taxRate.ratePercent, "taxRatePercent").toFixed(4)
      : "0.0000";

  return {
    productId: product.id,
    skuSnapshot: product.sku,
    productNameSnapshot: product.name,
    descriptionSnapshot: product.description,
    unitSnapshot: product.unit,
    itemTypeSnapshot: product.itemType,
    unitPrice: roundMoney(price.sellingPrice, "sellingPrice").toFixed(2),
    costPriceSnapshot: roundMoney(price.costPrice, "costPrice").toFixed(2),
    taxRateId: isTaxable ? (taxRate?.id ?? product.defaultTaxRateId) : null,
    taxRatePercent: resolvedTaxRate,
  };
}

function buildCatalogItem(
  row: RawProductRow,
  categoryMap: Map<string, string>,
  priceMap: Map<string, ProductPriceRecord>,
  taxMap: Map<string, RawTaxRateMiniRow>,
  showPricing: boolean,
): ProductCatalogItem {
  const price = showPricing ? (priceMap.get(row.id) ?? null) : null;
  const tax =
    showPricing && row.default_tax_rate_id
      ? (taxMap.get(row.default_tax_rate_id) ?? null)
      : null;

  let grossMarginAmount: string | null = null;
  let grossMarginPercent: string | null = null;
  if (showPricing && price) {
    const margin = computeGrossMargin(price.costPrice, price.sellingPrice);
    grossMarginAmount = margin.marginAmount;
    grossMarginPercent = margin.marginPercent;
  }

  return {
    id: row.id,
    companyId: row.company_id,
    categoryId: row.category_id,
    categoryName: row.category_id ? (categoryMap.get(row.category_id) ?? null) : null,
    sku: row.sku,
    name: row.name,
    brand: row.brand,
    description: row.description,
    unit: row.unit,
    itemType: row.item_type,
    taxCategory: row.tax_category,
    defaultTaxRateId: showPricing ? row.default_tax_rate_id : null,
    defaultTaxRateName: tax ? tax.name : null,
    defaultTaxRatePercent: tax
      ? toDecimal(tax.rate_percent, "taxRatePercent").toFixed(2)
      : null,
    isActive: row.is_active,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    currentPrice: price,
    grossMarginAmount,
    grossMarginPercent,
  };
}

async function assertProductExists(
  supabase: SupabaseClient,
  companyId: string,
  productId: string,
): Promise<RawProductRow> {
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("id", productId)
    .eq("company_id", companyId)
    .maybeSingle<RawProductRow>();

  if (error || !data) {
    throw new NotFoundError("Product not found.");
  }
  return data;
}

export async function listProductCategories(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<ProductCategory[]> {
  const { data, error } = await supabase
    .from("product_categories")
    .select("*")
    .eq("company_id", session.company.id)
    .order("name", { ascending: true })
    .returns<RawCategoryRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load product categories: ${error.message}`,
      "CATEGORY_READ_FAILED",
      500,
    );
  }

  return (data ?? []).map(mapCategoryRow);
}

export async function createProductCategory(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ProductCategory> {
  assertPermission(session, "product.manage_prices");
  const parsed = productCategoryCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid category data.",
    );
  }
  const input = parsed.data;

  const { data: dup } = await supabase
    .from("product_categories")
    .select("id")
    .eq("company_id", session.company.id)
    .eq("code", input.code)
    .maybeSingle<{ id: string }>();

  if (dup) {
    throw new ValidationError(`Category code '${input.code}' already exists.`);
  }

  const { data, error } = await supabase
    .from("product_categories")
    .insert({
      company_id: session.company.id,
      parent_id: input.parentId ?? null,
      code: input.code,
      name: input.name,
      description: input.description,
      is_active: true,
    })
    .select("*")
    .single<RawCategoryRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to create category: ${error?.message ?? "unknown"}`,
      "CATEGORY_CREATE_FAILED",
      400,
    );
  }

  const created = mapCategoryRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "product_category",
    entityId: created.id,
    entityNumber: created.code,
    action: "product_category.created",
    newValues: { code: created.code, name: created.name },
  });

  return created;
}

export async function updateProductCategory(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ProductCategory> {
  assertPermission(session, "product.manage_prices");
  const parsed = productCategoryUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid category update.",
    );
  }
  const input = parsed.data;

  if (input.parentId === input.id) {
    throw new ValidationError("Category cannot be its own parent.");
  }

  const { data: existing } = await supabase
    .from("product_categories")
    .select("*")
    .eq("id", input.id)
    .eq("company_id", session.company.id)
    .maybeSingle<RawCategoryRow>();

  if (!existing) {
    throw new NotFoundError("Product category not found.");
  }

  const { data, error } = await supabase
    .from("product_categories")
    .update({
      parent_id: input.parentId ?? null,
      code: input.code,
      name: input.name,
      description: input.description,
      is_active: input.isActive,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawCategoryRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update category: ${error?.message ?? "unknown"}`,
      "CATEGORY_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapCategoryRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "product_category",
    entityId: updated.id,
    entityNumber: updated.code,
    action: "product_category.updated",
    oldValues: { code: existing.code, name: existing.name, isActive: existing.is_active },
    newValues: { code: updated.code, name: updated.name, isActive: updated.isActive },
  });

  return updated;
}

export async function deleteProductCategory(
  supabase: SupabaseClient,
  session: UserSessionContext,
  categoryId: string,
): Promise<void> {
  assertPermission(session, "product.manage_prices");

  const { data: existing } = await supabase
    .from("product_categories")
    .select("*")
    .eq("id", categoryId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawCategoryRow>();

  if (!existing) {
    throw new NotFoundError("Product category not found.");
  }

  const { count } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("company_id", session.company.id)
    .eq("category_id", existing.id);

  if ((count ?? 0) > 0) {
    throw new ValidationError(
      `Kategori '${existing.name}' masih digunakan oleh ${count} produk. Ubah kategori produk tersebut terlebih dahulu sebelum menghapus.`,
    );
  }

  const { error } = await supabase
    .from("product_categories")
    .delete()
    .eq("id", existing.id)
    .eq("company_id", session.company.id);

  if (error) {
    throw new DomainError(
      `Failed to delete category: ${error.message}`,
      "CATEGORY_DELETE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "product_category",
    entityId: existing.id,
    entityNumber: existing.code,
    action: "product_category.deleted",
    oldValues: { code: existing.code, name: existing.name },
  });
}

export interface ListProductsOptions {
  search?: string;
  categoryId?: string;
  includeArchived?: boolean;
  itemType?: ProductItemType;
}

/**
 * Lists catalog items for the company, automatically stripping prices & margins for Warehouse role.
 */
export async function listProducts(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListProductsOptions = {},
): Promise<ProductCatalogItem[]> {
  const showPricing = canViewPricing(session);

  let query = supabase
    .from("products")
    .select("*")
    .eq("company_id", session.company.id)
    .order("name", { ascending: true });

  if (!options.includeArchived) {
    query = query.is("archived_at", null);
  }
  if (options.categoryId) {
    query = query.eq("category_id", options.categoryId);
  }
  if (options.itemType) {
    query = query.eq("item_type", options.itemType);
  }
  const search = options.search?.trim();
  if (search) {
    const safePattern = `%${search.replace(/[,%]/g, "")}%`;
    query = query.or(
      `name.ilike.${safePattern},sku.ilike.${safePattern},brand.ilike.${safePattern}`,
    );
  }

  const { data: productRows, error } = await query.returns<RawProductRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load products: ${error.message}`,
      "PRODUCT_READ_FAILED",
      500,
    );
  }

  const products = productRows ?? [];
  if (products.length === 0) return [];

  const categoriesRes = await supabase
    .from("product_categories")
    .select("id, name")
    .eq("company_id", session.company.id)
    .returns<{ id: string; name: string }[]>();

  const categoryMap = new Map<string, string>();
  for (const cat of categoriesRes.data ?? []) {
    categoryMap.set(cat.id, cat.name);
  }

  const priceMap = new Map<string, ProductPriceRecord>();
  const taxMap = new Map<string, RawTaxRateMiniRow>();

  if (showPricing) {
    const productIds = products.map((p) => p.id);
    const [pricesRes, taxesRes] = await Promise.all([
      supabase
        .from("product_prices")
        .select("*")
        .eq("company_id", session.company.id)
        .in("product_id", productIds)
        .eq("is_current", true)
        .returns<RawPriceRow[]>(),
      supabase
        .from("tax_rates")
        .select("id, name, rate_percent")
        .eq("company_id", session.company.id)
        .returns<RawTaxRateMiniRow[]>(),
    ]);

    for (const p of pricesRes.data ?? []) {
      priceMap.set(p.product_id, mapPriceRow(p));
    }
    for (const t of taxesRes.data ?? []) {
      taxMap.set(t.id, t);
    }
  }

  return products.map((row) =>
    buildCatalogItem(row, categoryMap, priceMap, taxMap, showPricing),
  );
}

/**
 * Loads full product detail and chronological immutable price history (stripped for Warehouse).
 */
export async function getProductDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  productId: string,
): Promise<ProductDetailData> {
  const showPricing = canViewPricing(session);
  const rawProduct = await assertProductExists(
    supabase,
    session.company.id,
    productId,
  );

  const categoryMap = new Map<string, string>();
  if (rawProduct.category_id) {
    const { data: cat } = await supabase
      .from("product_categories")
      .select("id, name")
      .eq("id", rawProduct.category_id)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; name: string }>();
    if (cat) categoryMap.set(cat.id, cat.name);
  }

  const priceMap = new Map<string, ProductPriceRecord>();
  const taxMap = new Map<string, RawTaxRateMiniRow>();
  let priceHistory: PriceHistoryEntry[] = [];

  if (showPricing) {
    const [priceRes, historyRes, taxRes, usersRes] = await Promise.all([
      supabase
        .from("product_prices")
        .select("*")
        .eq("company_id", session.company.id)
        .eq("product_id", productId)
        .eq("is_current", true)
        .maybeSingle<RawPriceRow>(),
      supabase
        .from("price_histories")
        .select("*")
        .eq("company_id", session.company.id)
        .eq("product_id", productId)
        .order("effective_date", { ascending: false })
        .order("created_at", { ascending: false })
        .returns<RawPriceHistoryRow[]>(),
      rawProduct.default_tax_rate_id
        ? supabase
            .from("tax_rates")
            .select("id, name, rate_percent")
            .eq("id", rawProduct.default_tax_rate_id)
            .eq("company_id", session.company.id)
            .maybeSingle<RawTaxRateMiniRow>()
        : Promise.resolve({ data: null }),
      supabase
        .from("users")
        .select("id, full_name")
        .eq("company_id", session.company.id)
        .returns<{ id: string; full_name: string }[]>(),
    ]);

    if (priceRes.data) {
      priceMap.set(productId, mapPriceRow(priceRes.data));
    }
    if (taxRes.data) {
      taxMap.set(taxRes.data.id, taxRes.data);
    }

    const userNameMap = new Map<string, string>();
    for (const u of usersRes.data ?? []) {
      userNameMap.set(u.id, u.full_name);
    }
    priceHistory = (historyRes.data ?? []).map((h) =>
      mapPriceHistoryRow(h, userNameMap),
    );
  }

  return {
    product: buildCatalogItem(
      rawProduct,
      categoryMap,
      priceMap,
      taxMap,
      showPricing,
    ),
    priceHistory,
  };
}

async function generateNextProductSku(
  supabase: SupabaseClient,
  companyId: string,
  itemType: ProductItemType,
): Promise<string> {
  const prefix = itemType === "service" ? "SVC" : "PRD";
  const { data: existingRows } = await supabase
    .from("products")
    .select("sku")
    .eq("company_id", companyId)
    .ilike("sku", `${prefix}-%`)
    .returns<{ sku: string }[]>();

  let maxNum = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, "i");
  for (const row of existingRows ?? []) {
    const match = pattern.exec(row.sku.trim());
    if (match?.[1]) {
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
}

export async function createProduct(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ProductCatalogItem> {
  assertPermission(session, "product.manage_prices");
  const parsed = productCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid product data.",
    );
  }
  const input = parsed.data;
  const resolvedSku =
    input.sku ??
    (await generateNextProductSku(supabase, session.company.id, input.itemType));

  const { data: dupSku } = await supabase
    .from("products")
    .select("id")
    .eq("company_id", session.company.id)
    .eq("sku", resolvedSku)
    .maybeSingle<{ id: string }>();

  if (dupSku) {
    throw new ValidationError(`SKU '${resolvedSku}' already exists.`);
  }

  const effectiveDate =
    input.effectiveDate ?? new Date().toISOString().slice(0, 10);
  const cost = roundMoney(input.costPrice, "costPrice").toNumber();
  const selling = roundMoney(input.sellingPrice, "sellingPrice").toNumber();

  const { data: createdProduct, error: prodErr } = await supabase
    .from("products")
    .insert({
      company_id: session.company.id,
      category_id: input.categoryId,
      sku: resolvedSku,
      name: input.name,
      brand: input.brand,
      description: input.description,
      unit: input.unit,
      item_type: input.itemType,
      tax_category: input.taxCategory,
      default_tax_rate_id: input.defaultTaxRateId,
      is_active: input.isActive,
      created_by: session.user.id,
    })
    .select("*")
    .single<RawProductRow>();

  if (prodErr || !createdProduct) {
    throw new DomainError(
      `Failed to create product: ${prodErr?.message ?? "unknown"}`,
      "PRODUCT_CREATE_FAILED",
      400,
    );
  }

  const { data: priceRow, error: priceErr } = await supabase
    .from("product_prices")
    .insert({
      company_id: session.company.id,
      product_id: createdProduct.id,
      currency: input.currency.toUpperCase(),
      cost_price: cost,
      selling_price: selling,
      effective_from: effectiveDate,
      is_current: true,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawPriceRow>();

  if (priceErr || !priceRow) {
    throw new DomainError(
      `Product created, but failed to initialize product price: ${priceErr?.message ?? "unknown"}`,
      "PRODUCT_PRICE_INIT_FAILED",
      500,
    );
  }

  const { error: historyErr } = await supabase.from("price_histories").insert({
    company_id: session.company.id,
    product_id: createdProduct.id,
    currency: input.currency.toUpperCase(),
    old_cost_price: null,
    new_cost_price: cost,
    old_selling_price: null,
    new_selling_price: selling,
    effective_date: effectiveDate,
    reason: input.initialPriceReason ?? "Initial catalog price",
    changed_by: session.user.id,
  });

  if (historyErr) {
    throw new DomainError(
      `Failed to record initial price history: ${historyErr.message}`,
      "PRICE_HISTORY_WRITE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "product",
    entityId: createdProduct.id,
    entityNumber: createdProduct.sku,
    action: "product.created",
    newValues: {
      sku: createdProduct.sku,
      name: createdProduct.name,
      costPrice: cost,
      sellingPrice: selling,
      effectiveDate,
    },
  });

  const mappedPrice = mapPriceRow(priceRow);
  const priceMap = new Map([[createdProduct.id, mappedPrice]]);
  return buildCatalogItem(
    createdProduct,
    new Map(),
    priceMap,
    new Map(),
    true,
  );
}

export async function updateProduct(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ProductCatalogItem> {
  assertPermission(session, "product.manage_prices");
  const parsed = productUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid product update.",
    );
  }
  const input = parsed.data;

  const existing = await assertProductExists(
    supabase,
    session.company.id,
    input.id,
  );

  if (existing.archived_at) {
    throw new ValidationError(
      "Archived product cannot be edited. Restore it first.",
    );
  }

  if (existing.sku !== input.sku) {
    const { data: dupSku } = await supabase
      .from("products")
      .select("id")
      .eq("company_id", session.company.id)
      .eq("sku", input.sku)
      .neq("id", existing.id)
      .maybeSingle<{ id: string }>();

    if (dupSku) {
      throw new ValidationError(`SKU '${input.sku}' is already in use.`);
    }
  }

  const { data, error } = await supabase
    .from("products")
    .update({
      category_id: input.categoryId,
      sku: input.sku,
      name: input.name,
      brand: input.brand,
      description: input.description,
      unit: input.unit,
      item_type: input.itemType,
      tax_category: input.taxCategory,
      default_tax_rate_id: input.defaultTaxRateId,
      is_active: input.isActive,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawProductRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update product: ${error?.message ?? "unknown"}`,
      "PRODUCT_UPDATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "product",
    entityId: data.id,
    entityNumber: data.sku,
    action: "product.updated",
    oldValues: {
      sku: existing.sku,
      name: existing.name,
      unit: existing.unit,
      isActive: existing.is_active,
    },
    newValues: {
      sku: data.sku,
      name: data.name,
      unit: data.unit,
      isActive: data.is_active,
    },
  });

  return buildCatalogItem(data, new Map(), new Map(), new Map(), true);
}

/**
 * Updates active product price by closing the prior price window, inserting a new current price,
 * and appending an immutable `price_histories` entry without touching historical transactions.
 */
export async function updateProductPrice(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<{ price: ProductPriceRecord; history: PriceHistoryEntry }> {
  assertPermission(session, "product.manage_prices");
  const parsed = productPriceUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid price update input.",
    );
  }
  const input = parsed.data;

  const product = await assertProductExists(
    supabase,
    session.company.id,
    input.productId,
  );
  if (product.archived_at) {
    throw new ValidationError(
      "Cannot update price on an archived product.",
    );
  }

  const nextCost = roundMoney(input.costPrice, "costPrice");
  const nextSelling = roundMoney(input.sellingPrice, "sellingPrice");
  const nextCurrency = input.currency.toUpperCase();

  const { data: currentRow, error: currErr } = await supabase
    .from("product_prices")
    .select("*")
    .eq("company_id", session.company.id)
    .eq("product_id", product.id)
    .eq("is_current", true)
    .maybeSingle<RawPriceRow>();

  if (currErr) {
    throw new DomainError(
      `Failed to read current price: ${currErr.message}`,
      "PRICE_READ_FAILED",
      500,
    );
  }

  let oldCost: number | null = null;
  let oldSelling: number | null = null;

  if (currentRow) {
    const prevCost = roundMoney(currentRow.cost_price, "oldCostPrice");
    const prevSelling = roundMoney(currentRow.selling_price, "oldSellingPrice");

    if (
      prevCost.eq(nextCost) &&
      prevSelling.eq(nextSelling) &&
      currentRow.currency === nextCurrency
    ) {
      throw new ValidationError(
        "New cost and selling prices match the current price. No price change detected.",
      );
    }

    if (input.effectiveDate < currentRow.effective_from) {
      throw new ValidationError(
        `Effective date (${input.effectiveDate}) cannot precede the current price effective date (${currentRow.effective_from}).`,
      );
    }

    oldCost = prevCost.toNumber();
    oldSelling = prevSelling.toNumber();

    const { error: closeErr } = await supabase
      .from("product_prices")
      .update({
        is_current: false,
        effective_to: input.effectiveDate,
        updated_by: session.user.id,
      })
      .eq("id", currentRow.id)
      .eq("company_id", session.company.id);

    if (closeErr) {
      throw new DomainError(
        `Failed to close previous product price: ${closeErr.message}`,
        "PRICE_CLOSE_FAILED",
        500,
      );
    }
  }

  const { data: newPriceRow, error: insertPriceErr } = await supabase
    .from("product_prices")
    .insert({
      company_id: session.company.id,
      product_id: product.id,
      currency: nextCurrency,
      cost_price: nextCost.toNumber(),
      selling_price: nextSelling.toNumber(),
      effective_from: input.effectiveDate,
      is_current: true,
      updated_by: session.user.id,
    })
    .select("*")
    .single<RawPriceRow>();

  if (insertPriceErr || !newPriceRow) {
    throw new DomainError(
      `Failed to insert new active price: ${insertPriceErr?.message ?? "unknown"}`,
      "PRICE_INSERT_FAILED",
      500,
    );
  }

  const { data: historyRow, error: historyErr } = await supabase
    .from("price_histories")
    .insert({
      company_id: session.company.id,
      product_id: product.id,
      currency: nextCurrency,
      old_cost_price: oldCost,
      new_cost_price: nextCost.toNumber(),
      old_selling_price: oldSelling,
      new_selling_price: nextSelling.toNumber(),
      effective_date: input.effectiveDate,
      reason: input.reason,
      changed_by: session.user.id,
    })
    .select("*")
    .single<RawPriceHistoryRow>();

  if (historyErr || !historyRow) {
    throw new DomainError(
      `Failed to record immutable price history: ${historyErr?.message ?? "unknown"}`,
      "PRICE_HISTORY_WRITE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "product_price",
    entityId: product.id,
    entityNumber: product.sku,
    action: "product_price.updated",
    oldValues: {
      costPrice: oldCost,
      sellingPrice: oldSelling,
      currency: currentRow?.currency ?? nextCurrency,
    },
    newValues: {
      costPrice: nextCost.toFixed(2),
      sellingPrice: nextSelling.toFixed(2),
      currency: nextCurrency,
      effectiveDate: input.effectiveDate,
    },
    reason: input.reason,
  });

  const userMap = new Map([[session.user.id, session.user.fullName]]);
  return {
    price: mapPriceRow(newPriceRow),
    history: mapPriceHistoryRow(historyRow, userMap),
  };
}

export async function setProductArchiveStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<ProductCatalogItem> {
  assertPermission(session, "product.manage_prices");
  const parsed = productArchiveSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid archive input.",
    );
  }
  const input = parsed.data;

  const existing = await assertProductExists(
    supabase,
    session.company.id,
    input.productId,
  );

  const { data, error } = await supabase
    .from("products")
    .update({
      archived_at: input.archive ? new Date().toISOString() : null,
      archived_by: input.archive ? session.user.id : null,
      is_active: !input.archive,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawProductRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update product archive status: ${error?.message ?? "unknown"}`,
      "PRODUCT_ARCHIVE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "product",
    entityId: data.id,
    entityNumber: data.sku,
    action: input.archive ? "product.archived" : "product.restored",
    reason: input.reason ?? null,
  });

  return buildCatalogItem(data, new Map(), new Map(), new Map(), true);
}

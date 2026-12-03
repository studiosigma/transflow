import type { SupabaseClient } from "@supabase/supabase-js";
import {
  calculateDocumentTotals,
  type DocumentTotalsResult,
  roundMoney,
} from "@/lib/decimal/money";
import { NotFoundError, ValidationError } from "@/lib/errors/domain-errors";
import type {
  CustomerTaxStatus,
  DiscountType,
  ProductItemType,
  ProductTaxCategory,
  TaxCalculationMode,
  UserSessionContext,
} from "@/types/domain";

export interface TransactionLineInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  discountType: DiscountType;
  discountValue: number;
  taxRateId: string | null;
  descriptionOverride: string | null;
  notes: string | null;
}

export interface ResolvedTransactionLine {
  line_no: number;
  product_id: string;
  sku_snapshot: string;
  product_name_snapshot: string;
  description_snapshot: string | null;
  unit_snapshot: string;
  item_type_snapshot: ProductItemType;
  quantity: string;
  unit_price: string;
  cost_price_snapshot: string;
  discount_type: DiscountType;
  discount_value: string;
  discount_amount: string;
  tax_rate_id: string | null;
  tax_rate_percent: string;
  tax_amount: string;
  line_subtotal: string;
  line_total: string;
  notes: string | null;
}

export interface ResolvedTransactionComputation {
  totals: DocumentTotalsResult;
  resolvedLines: ResolvedTransactionLine[];
  customerAddress: string;
  customerBillingAddress: string | null;
  customerShippingAddress: string | null;
}

/**
 * Shared server-side snapshot & canonical decimal calculator used by Quotations and Manual POs.
 * Always resolves master SKU, description, unit, cost_price_snapshot, and tax rates from DB.
 */
export async function resolveTransactionItemsAndTotals(
  supabase: SupabaseClient,
  session: UserSessionContext,
  input: {
    customerId: string;
    customerContactId: string | null;
    headerDiscountType: DiscountType;
    headerDiscountValue: number;
    items: TransactionLineInput[];
  },
): Promise<ResolvedTransactionComputation> {
  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .select(
      "id, address, billing_address, shipping_address, tax_status, archived_at",
    )
    .eq("id", input.customerId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      address: string;
      billing_address: string | null;
      shipping_address: string | null;
      tax_status: CustomerTaxStatus;
      archived_at: string | null;
    }>();

  if (custErr || !customer) {
    throw new NotFoundError("Selected customer was not found.");
  }
  if (customer.archived_at) {
    throw new ValidationError(
      "Cannot create or update a transaction for an archived customer.",
    );
  }

  if (input.customerContactId) {
    const { data: contact } = await supabase
      .from("customer_contacts")
      .select("id, is_active")
      .eq("id", input.customerContactId)
      .eq("customer_id", customer.id)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; is_active: boolean }>();

    if (!contact || !contact.is_active) {
      throw new ValidationError(
        "Selected PIC contact is invalid or inactive for this customer.",
      );
    }
  }

  const productIds = Array.from(new Set(input.items.map((i) => i.productId)));

  const [productsRes, pricesRes, taxRatesRes, settingsRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, sku, name, description, unit, item_type, tax_category, default_tax_rate_id, is_active, archived_at",
      )
      .eq("company_id", session.company.id)
      .in("id", productIds)
      .returns<
        {
          id: string;
          sku: string;
          name: string;
          description: string | null;
          unit: string;
          item_type: ProductItemType;
          tax_category: ProductTaxCategory;
          default_tax_rate_id: string | null;
          is_active: boolean;
          archived_at: string | null;
        }[]
      >(),
    supabase
      .from("product_prices")
      .select("product_id, cost_price")
      .eq("company_id", session.company.id)
      .in("product_id", productIds)
      .eq("is_current", true)
      .returns<{ product_id: string; cost_price: string | number }[]>(),
    supabase
      .from("tax_rates")
      .select("id, rate_percent, is_active")
      .eq("company_id", session.company.id)
      .returns<
        { id: string; rate_percent: string | number; is_active: boolean }[]
      >(),
    supabase
      .from("settings")
      .select("default_tax_rate_id, tax_calculation_mode")
      .eq("company_id", session.company.id)
      .maybeSingle<{
        default_tax_rate_id: string | null;
        tax_calculation_mode: TaxCalculationMode;
      }>(),
  ]);

  const productMap = new Map(
    (productsRes.data ?? []).map((p) => [p.id, p]),
  );
  const costMap = new Map(
    (pricesRes.data ?? []).map((p) => [
      p.product_id,
      roundMoney(p.cost_price, "costPriceSnapshot").toFixed(2),
    ]),
  );
  const taxMap = new Map((taxRatesRes.data ?? []).map((t) => [t.id, t]));

  const defaultCompanyTaxId = settingsRes.data?.default_tax_rate_id ?? null;
  const taxCalculationMode: TaxCalculationMode =
    settingsRes.data?.tax_calculation_mode ?? "line_sum";

  const calcInputs = input.items.map((item) => {
    const product = productMap.get(item.productId);
    if (!product) {
      throw new NotFoundError(`Product ${item.productId} not found.`);
    }
    if (!product.is_active || product.archived_at) {
      throw new ValidationError(
        `Product '${product.name}' (${product.sku}) is inactive or archived.`,
      );
    }

    const isCustomerTaxExempt =
      customer.tax_status === "exempt" || customer.tax_status === "export";
    const isProductTaxable = product.tax_category === "taxable";

    let resolvedTaxRateId: string | null = item.taxRateId;
    let resolvedTaxPercent = "0";

    if (item.taxRateId) {
      const explicitTax = taxMap.get(item.taxRateId);
      if (!explicitTax || !explicitTax.is_active) {
        throw new ValidationError(
          "Selected line tax rate is invalid or inactive.",
        );
      }
      resolvedTaxPercent = String(explicitTax.rate_percent);
    } else if (isProductTaxable && !isCustomerTaxExempt) {
      const fallbackTaxId = product.default_tax_rate_id ?? defaultCompanyTaxId;
      if (fallbackTaxId && taxMap.has(fallbackTaxId)) {
        const fallbackTax = taxMap.get(fallbackTaxId)!;
        resolvedTaxRateId = fallbackTax.id;
        resolvedTaxPercent = String(fallbackTax.rate_percent);
      }
    }

    return {
      item,
      product,
      costPriceSnapshot: costMap.get(product.id) ?? "0.00",
      resolvedTaxRateId,
      calcInput: {
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountType: item.discountType,
        discountValue: item.discountValue,
        taxRatePercent: resolvedTaxPercent,
      },
    };
  });

  const defaultTaxPercentForHeader =
    defaultCompanyTaxId && taxMap.has(defaultCompanyTaxId)
      ? String(taxMap.get(defaultCompanyTaxId)!.rate_percent)
      : "0";

  const totals = calculateDocumentTotals(
    calcInputs.map((entry) => entry.calcInput),
    {
      headerDiscountType: input.headerDiscountType,
      headerDiscountValue: input.headerDiscountValue,
      taxCalculationMode,
      headerTaxRatePercent: defaultTaxPercentForHeader,
    },
  );

  const resolvedLines: ResolvedTransactionLine[] = calcInputs.map(
    (entry, idx) => {
      const lineCalc = totals.lines[idx]!;
      return {
        line_no: idx + 1,
        product_id: entry.product.id,
        sku_snapshot: entry.product.sku,
        product_name_snapshot: entry.product.name,
        description_snapshot:
          entry.item.descriptionOverride ?? entry.product.description,
        unit_snapshot: entry.product.unit,
        item_type_snapshot: entry.product.item_type,
        quantity: lineCalc.quantity,
        unit_price: lineCalc.unitPrice,
        cost_price_snapshot: entry.costPriceSnapshot,
        discount_type: entry.item.discountType,
        discount_value: roundMoney(
          entry.item.discountValue,
          "discountValue",
        ).toFixed(2),
        discount_amount: lineCalc.discountAmount,
        tax_rate_id: entry.resolvedTaxRateId,
        tax_rate_percent: lineCalc.taxRatePercent,
        tax_amount: lineCalc.taxAmount,
        line_subtotal: lineCalc.lineSubtotal,
        line_total: lineCalc.lineTotal,
        notes: entry.item.notes,
      };
    },
  );

  return {
    totals,
    resolvedLines,
    customerAddress: customer.address,
    customerBillingAddress: customer.billing_address,
    customerShippingAddress: customer.shipping_address,
  };
}

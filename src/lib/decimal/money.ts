import Decimal from "decimal.js";
import { ValidationError } from "@/lib/errors/domain-errors";
import type {
  DiscountType,
  InvoiceStatus,
  TaxCalculationMode,
} from "@/types/domain";

const MoneyDecimal = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type NumericInput = Decimal.Value;

export interface LineCalculationInput {
  quantity: NumericInput;
  unitPrice: NumericInput;
  discountType?: DiscountType;
  discountValue?: NumericInput;
  taxRatePercent?: NumericInput;
}

export interface LineCalculationResult {
  quantity: string;
  unitPrice: string;
  lineSubtotal: string;
  discountAmount: string;
  taxBase: string;
  taxRatePercent: string;
  taxAmount: string;
  lineTotal: string;
}

export interface DocumentCalculationOptions {
  headerDiscountType?: DiscountType;
  headerDiscountValue?: NumericInput;
  taxCalculationMode?: TaxCalculationMode;
  headerTaxRatePercent?: NumericInput;
}

export interface DocumentTotalsResult {
  lines: LineCalculationResult[];
  subtotal: string;
  lineDiscountTotal: string;
  headerDiscountTotal: string;
  discountTotal: string;
  taxBase: string;
  taxTotal: string;
  grandTotal: string;
}

export interface InvoiceFinancialInput {
  originalTotal: NumericInput;
  creditNoteTotal?: NumericInput;
  debitNoteTotal?: NumericInput;
  paidTotal?: NumericInput;
  dueDate: string; // YYYY-MM-DD
  currentStatus: InvoiceStatus;
  asOfDate?: string; // YYYY-MM-DD
}

export interface InvoiceFinancialResult {
  originalTotal: string;
  creditNoteTotal: string;
  debitNoteTotal: string;
  netInvoiceTotal: string;
  paidTotal: string;
  outstandingAmount: string;
  overpaidAmount: string;
  effectiveStatus: InvoiceStatus;
}

/**
 * Parses a numeric input strictly into Decimal, rejecting NaN, empty strings, and Infinity.
 */
export function toDecimal(value: NumericInput, fieldName = "value"): Decimal {
  if (typeof value === "string" && value.trim() === "") {
    throw new ValidationError(`${fieldName} cannot be empty.`);
  }
  try {
    const parsed = new MoneyDecimal(value);
    if (!parsed.isFinite()) {
      throw new ValidationError(`${fieldName} must be a finite number.`);
    }
    return parsed;
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(`${fieldName} is not a valid decimal number.`);
  }
}

export function roundMoney(value: NumericInput, fieldName = "amount"): Decimal {
  return toDecimal(value, fieldName).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function roundQty(value: NumericInput, fieldName = "quantity"): Decimal {
  return toDecimal(value, fieldName).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

/**
 * Calculates canonical line-item monetary totals using exact decimal arithmetic.
 */
export function calculateLineItem(
  input: LineCalculationInput,
): LineCalculationResult {
  const quantity = roundQty(input.quantity, "quantity");
  if (quantity.lte(0)) {
    throw new ValidationError("quantity must be greater than zero.");
  }

  const unitPrice = roundMoney(input.unitPrice, "unitPrice");
  if (unitPrice.lt(0)) {
    throw new ValidationError("unitPrice cannot be negative.");
  }

  const discountType: DiscountType = input.discountType ?? "none";
  const discountValue = toDecimal(input.discountValue ?? 0, "discountValue");
  if (discountValue.lt(0)) {
    throw new ValidationError("discountValue cannot be negative.");
  }

  const taxRatePercent = toDecimal(input.taxRatePercent ?? 0, "taxRatePercent");
  if (taxRatePercent.lt(0) || taxRatePercent.gt(100)) {
    throw new ValidationError("taxRatePercent must be between 0 and 100.");
  }

  const lineSubtotal = roundMoney(quantity.mul(unitPrice), "lineSubtotal");

  let discountAmount = new MoneyDecimal(0);
  if (discountType === "percentage") {
    if (discountValue.gt(100)) {
      throw new ValidationError("Percentage discount cannot exceed 100%.");
    }
    discountAmount = roundMoney(
      lineSubtotal.mul(discountValue).div(100),
      "discountAmount",
    );
  } else if (discountType === "fixed_amount") {
    discountAmount = roundMoney(discountValue, "discountAmount");
    if (discountAmount.gt(lineSubtotal)) {
      throw new ValidationError(
        "Fixed line discount cannot exceed line subtotal.",
      );
    }
  }

  const taxBase = lineSubtotal.sub(discountAmount);
  const taxAmount = roundMoney(
    taxBase.mul(taxRatePercent).div(100),
    "taxAmount",
  );
  const lineTotal = taxBase.add(taxAmount);

  return {
    quantity: quantity.toFixed(4),
    unitPrice: unitPrice.toFixed(2),
    lineSubtotal: lineSubtotal.toFixed(2),
    discountAmount: discountAmount.toFixed(2),
    taxBase: taxBase.toFixed(2),
    taxRatePercent: taxRatePercent.toFixed(4),
    taxAmount: taxAmount.toFixed(2),
    lineTotal: lineTotal.toFixed(2),
  };
}

/**
 * Calculates canonical document header totals from line items and optional header discount.
 */
export function calculateDocumentTotals(
  lineInputs: LineCalculationInput[],
  options: DocumentCalculationOptions = {},
): DocumentTotalsResult {
  const lines = lineInputs.map(calculateLineItem);

  const subtotal = lines.reduce(
    (acc, line) => acc.add(line.lineSubtotal),
    new MoneyDecimal(0),
  );
  const lineDiscountTotal = lines.reduce(
    (acc, line) => acc.add(line.discountAmount),
    new MoneyDecimal(0),
  );
  const netAfterLineDiscounts = subtotal.sub(lineDiscountTotal);

  const headerDiscountType: DiscountType = options.headerDiscountType ?? "none";
  const headerDiscountValue = toDecimal(
    options.headerDiscountValue ?? 0,
    "headerDiscountValue",
  );
  if (headerDiscountValue.lt(0)) {
    throw new ValidationError("headerDiscountValue cannot be negative.");
  }

  let headerDiscountTotal = new MoneyDecimal(0);
  if (headerDiscountType === "percentage") {
    if (headerDiscountValue.gt(100)) {
      throw new ValidationError(
        "Header percentage discount cannot exceed 100%.",
      );
    }
    headerDiscountTotal = roundMoney(
      netAfterLineDiscounts.mul(headerDiscountValue).div(100),
    );
  } else if (headerDiscountType === "fixed_amount") {
    headerDiscountTotal = roundMoney(headerDiscountValue);
    if (headerDiscountTotal.gt(netAfterLineDiscounts)) {
      throw new ValidationError(
        "Header fixed discount cannot exceed net subtotal after line discounts.",
      );
    }
  }

  const discountTotal = lineDiscountTotal.add(headerDiscountTotal);
  const taxBase = subtotal.sub(discountTotal);

  const taxMode: TaxCalculationMode = options.taxCalculationMode ?? "line_sum";
  let taxTotal = new MoneyDecimal(0);

  if (taxMode === "header_net") {
    const headerTaxRate = toDecimal(
      options.headerTaxRatePercent ?? 0,
      "headerTaxRatePercent",
    );
    if (headerTaxRate.lt(0) || headerTaxRate.gt(100)) {
      throw new ValidationError("headerTaxRatePercent must be between 0 and 100.");
    }
    taxTotal = roundMoney(taxBase.mul(headerTaxRate).div(100));
  } else {
    const rawLineTaxSum = lines.reduce(
      (acc, line) => acc.add(line.taxAmount),
      new MoneyDecimal(0),
    );
    if (headerDiscountTotal.isZero() || netAfterLineDiscounts.isZero()) {
      taxTotal = rawLineTaxSum;
    } else {
      taxTotal = roundMoney(
        rawLineTaxSum.mul(taxBase).div(netAfterLineDiscounts),
      );
    }
  }

  const grandTotal = taxBase.add(taxTotal);

  return {
    lines,
    subtotal: subtotal.toFixed(2),
    lineDiscountTotal: lineDiscountTotal.toFixed(2),
    headerDiscountTotal: headerDiscountTotal.toFixed(2),
    discountTotal: discountTotal.toFixed(2),
    taxBase: taxBase.toFixed(2),
    taxTotal: taxTotal.toFixed(2),
    grandTotal: grandTotal.toFixed(2),
  };
}

/**
 * Evaluates net invoice collectible amount, outstanding balance, and effective status.
 */
export function calculateInvoiceFinancials(
  input: InvoiceFinancialInput,
): InvoiceFinancialResult {
  const originalTotal = roundMoney(input.originalTotal, "originalTotal");
  const creditNoteTotal = roundMoney(
    input.creditNoteTotal ?? 0,
    "creditNoteTotal",
  );
  const debitNoteTotal = roundMoney(
    input.debitNoteTotal ?? 0,
    "debitNoteTotal",
  );
  const paidTotal = roundMoney(input.paidTotal ?? 0, "paidTotal");

  if (
    originalTotal.lt(0) ||
    creditNoteTotal.lt(0) ||
    debitNoteTotal.lt(0) ||
    paidTotal.lt(0)
  ) {
    throw new ValidationError("Invoice financial amounts cannot be negative.");
  }

  const netInvoiceTotal = originalTotal.sub(creditNoteTotal).add(debitNoteTotal);
  if (netInvoiceTotal.lt(0)) {
    throw new ValidationError(
      "Credit notes cannot reduce net invoice total below zero.",
    );
  }

  const diff = netInvoiceTotal.sub(paidTotal);
  const outstandingAmount = diff.gt(0) ? diff : new MoneyDecimal(0);
  const overpaidAmount = diff.lt(0) ? diff.abs() : new MoneyDecimal(0);

  const asOfDate =
    input.asOfDate ?? new Date().toISOString().slice(0, 10);

  let effectiveStatus: InvoiceStatus = input.currentStatus;
  if (
    input.currentStatus !== "draft" &&
    input.currentStatus !== "cancelled"
  ) {
    if (outstandingAmount.eq(0)) {
      effectiveStatus = "paid";
    } else if (input.dueDate < asOfDate) {
      effectiveStatus = "overdue";
    } else if (paidTotal.gt(0)) {
      effectiveStatus = "partially_paid";
    } else {
      effectiveStatus = "issued";
    }
  }

  return {
    originalTotal: originalTotal.toFixed(2),
    creditNoteTotal: creditNoteTotal.toFixed(2),
    debitNoteTotal: debitNoteTotal.toFixed(2),
    netInvoiceTotal: netInvoiceTotal.toFixed(2),
    paidTotal: paidTotal.toFixed(2),
    outstandingAmount: outstandingAmount.toFixed(2),
    overpaidAmount: overpaidAmount.toFixed(2),
    effectiveStatus,
  };
}

/**
 * Formats monetary strings/numbers cleanly without IEEE-754 drift.
 */
export function formatCurrency(
  value: NumericInput,
  currency = "IDR",
  options: { showZeroDecimals?: boolean } = {},
): string {
  const rounded = roundMoney(value, "currencyValue");
  const isNegative = rounded.isNegative();
  const abs = rounded.abs();

  if (currency.toUpperCase() === "IDR") {
    const fixed = abs.toFixed(2);
    const parts = fixed.split(".");
    const intPart = parts[0] ?? "0";
    const decPart = parts[1] ?? "00";
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    const showDecimals = options.showZeroDecimals || decPart !== "00";
    const formatted = showDecimals
      ? `Rp${grouped},${decPart}`
      : `Rp${grouped}`;
    return isNegative ? `-${formatted}` : formatted;
  }

  const num = Number(rounded.toFixed(2));
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: options.showZeroDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(num);
}

const ONES = [
  "",
  "Satu",
  "Dua",
  "Tiga",
  "Empat",
  "Lima",
  "Enam",
  "Tujuh",
  "Delapan",
  "Sembilan",
  "Sepuluh",
  "Sebelas",
];

function convertBelowThousand(n: number): string {
  if (n === 0) return "";
  if (n < 12) return ONES[n] ?? "";
  if (n < 20) return `${ONES[n - 10] ?? ""} Belas`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return rem === 0
      ? `${ONES[tens] ?? ""} Puluh`
      : `${ONES[tens] ?? ""} Puluh ${ONES[rem] ?? ""}`;
  }
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const head = hundreds === 1 ? "Seratus" : `${ONES[hundreds] ?? ""} Ratus`;
  return rem === 0 ? head : `${head} ${convertBelowThousand(rem)}`;
}

const SCALES = ["", "Ribu", "Juta", "Miliar", "Triliun", "Kuadriliun"];

/**
 * Converts a monetary amount into Indonesian words (Terbilang) for Kwitansi.
 */
export function amountToIndonesianWords(
  value: NumericInput,
  currencyLabel = "Rupiah",
): string {
  const rounded = roundMoney(value, "amount");
  if (rounded.isNegative()) {
    throw new ValidationError("Terbilang amount cannot be negative.");
  }

  const wholeStr = rounded.trunc().toFixed(0);
  if (wholeStr === "0") {
    return `Nol ${currencyLabel}`;
  }

  // Split into 3-digit groups from right to left to support arbitrarily large numbers
  const groups: number[] = [];
  for (let i = wholeStr.length; i > 0; i -= 3) {
    const start = Math.max(0, i - 3);
    groups.push(Number.parseInt(wholeStr.slice(start, i), 10));
  }

  if (groups.length > SCALES.length) {
    throw new ValidationError("Amount exceeds maximum terbilang scale.");
  }

  const parts: string[] = [];
  for (let idx = groups.length - 1; idx >= 0; idx--) {
    const groupVal = groups[idx] ?? 0;
    if (groupVal === 0) continue;

    if (idx === 1 && groupVal === 1) {
      parts.push("Seribu");
    } else {
      const scale = SCALES[idx] ?? "";
      const words = convertBelowThousand(groupVal);
      parts.push(scale ? `${words} ${scale}` : words);
    }
  }

  return `${parts.join(" ")} ${currencyLabel}`.trim();
}

import { describe, expect, it } from "vitest";
import {
  amountToIndonesianWords,
  calculateDocumentTotals,
  calculateInvoiceFinancials,
  calculateLineItem,
  formatCurrency,
} from "@/lib/decimal/money";
import { ValidationError } from "@/lib/errors/domain-errors";

describe("Canonical Decimal Financial Engine", () => {
  it("avoids IEEE-754 floating point drift on line calculations", () => {
    const line = calculateLineItem({
      quantity: "3",
      unitPrice: "19.99",
      discountType: "none",
      taxRatePercent: "11",
    });

    // 3 * 19.99 = 59.97; 11% of 59.97 = 6.5967 -> rounded HALF_UP to 6.60
    expect(line.lineSubtotal).toBe("59.97");
    expect(line.discountAmount).toBe("0.00");
    expect(line.taxBase).toBe("59.97");
    expect(line.taxAmount).toBe("6.60");
    expect(line.lineTotal).toBe("66.57");
  });

  it("handles percentage and fixed discounts accurately", () => {
    const pctLine = calculateLineItem({
      quantity: 10,
      unitPrice: 8000000,
      discountType: "percentage",
      discountValue: 5,
      taxRatePercent: 11,
    });

    // 80,000,000 - 5% (4,000,000) = 76,000,000; 11% tax = 8,360,000; total = 84,360,000
    expect(pctLine.lineSubtotal).toBe("80000000.00");
    expect(pctLine.discountAmount).toBe("4000000.00");
    expect(pctLine.taxBase).toBe("76000000.00");
    expect(pctLine.taxAmount).toBe("8360000.00");
    expect(pctLine.lineTotal).toBe("84360000.00");

    const fixedLine = calculateLineItem({
      quantity: 2,
      unitPrice: 500000,
      discountType: "fixed_amount",
      discountValue: 100000,
      taxRatePercent: 12,
    });
    expect(fixedLine.taxBase).toBe("900000.00");
    expect(fixedLine.taxAmount).toBe("108000.00");
    expect(fixedLine.lineTotal).toBe("1008000.00");
  });

  it("rejects invalid quantities, negative prices, and excessive discounts", () => {
    expect(() =>
      calculateLineItem({ quantity: 0, unitPrice: 1000 }),
    ).toThrowError(ValidationError);

    expect(() =>
      calculateLineItem({ quantity: 1, unitPrice: -500 }),
    ).toThrowError(ValidationError);

    expect(() =>
      calculateLineItem({
        quantity: 1,
        unitPrice: 1000,
        discountType: "fixed_amount",
        discountValue: 1500,
      }),
    ).toThrowError(ValidationError);
  });

  it("computes multi-line document totals in line_sum and header_net modes", () => {
    const lines = [
      { quantity: 10, unitPrice: 8000000, taxRatePercent: 11 },
      { quantity: 5, unitPrice: 9000000, taxRatePercent: 11 },
    ];

    const lineSum = calculateDocumentTotals(lines, {
      taxCalculationMode: "line_sum",
    });

    // 80jt + 45jt = 125jt; tax 11% = 13.75jt; grand = 138.75jt
    expect(lineSum.subtotal).toBe("125000000.00");
    expect(lineSum.taxBase).toBe("125000000.00");
    expect(lineSum.taxTotal).toBe("13750000.00");
    expect(lineSum.grandTotal).toBe("138750000.00");

    const withHeaderDiscount = calculateDocumentTotals(lines, {
      headerDiscountType: "fixed_amount",
      headerDiscountValue: 5000000,
      taxCalculationMode: "header_net",
      headerTaxRatePercent: 11,
    });

    expect(withHeaderDiscount.taxBase).toBe("120000000.00");
    expect(withHeaderDiscount.taxTotal).toBe("13200000.00");
    expect(withHeaderDiscount.grandTotal).toBe("133200000.00");
  });

  it("tracks partial payment, credit/debit notes, paid and overdue invoice status", () => {
    // Scenario from Master Prompt Section 39: Invoice 100jt, Pay 50jt -> Outstanding 50jt (Partially Paid)
    const partial = calculateInvoiceFinancials({
      originalTotal: "100000000.00",
      paidTotal: "50000000.00",
      dueDate: "2026-12-31",
      asOfDate: "2026-11-28",
      currentStatus: "issued",
    });

    expect(partial.outstandingAmount).toBe("50000000.00");
    expect(partial.effectiveStatus).toBe("partially_paid");

    // Next Payment 50jt -> Outstanding 0, Paid
    const settled = calculateInvoiceFinancials({
      originalTotal: "100000000.00",
      paidTotal: "100000000.00",
      dueDate: "2026-12-31",
      asOfDate: "2026-11-28",
      currentStatus: "partially_paid",
    });

    expect(settled.outstandingAmount).toBe("0.00");
    expect(settled.effectiveStatus).toBe("paid");

    // Credit Note 10jt + Debit Note 5jt -> Net 95jt; past due date -> Overdue
    const adjustedOverdue = calculateInvoiceFinancials({
      originalTotal: "100000000.00",
      creditNoteTotal: "10000000.00",
      debitNoteTotal: "5000000.00",
      paidTotal: "45000000.00",
      dueDate: "2026-11-01",
      asOfDate: "2026-11-28",
      currentStatus: "issued",
    });

    expect(adjustedOverdue.netInvoiceTotal).toBe("95000000.00");
    expect(adjustedOverdue.outstandingAmount).toBe("50000000.00");
    expect(adjustedOverdue.effectiveStatus).toBe("overdue");
  });

  it("formats IDR and USD currency values cleanly", () => {
    expect(formatCurrency("125000000", "IDR")).toBe("Rp125.000.000");
    expect(formatCurrency("125000000.50", "IDR")).toBe("Rp125.000.000,50");
    expect(formatCurrency("-50000", "IDR")).toBe("-Rp50.000");
    expect(formatCurrency("1250.5", "USD")).toBe("$1,250.5");
  });

  it("converts rupiah amounts to Indonesian words (terbilang) for Kwitansi", () => {
    expect(amountToIndonesianWords(0)).toBe("Nol Rupiah");
    expect(amountToIndonesianWords(1500)).toBe("Seribu Lima Ratus Rupiah");
    expect(amountToIndonesianWords("125000000")).toBe(
      "Seratus Dua Puluh Lima Juta Rupiah",
    );
    expect(amountToIndonesianWords("1050000000")).toBe(
      "Satu Miliar Lima Puluh Juta Rupiah",
    );
  });
});

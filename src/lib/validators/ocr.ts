import { z } from "zod";

export const ocrTargetEntitySchema = z.enum(["customer_po", "tax_invoice"]);

export const ocrCreateJobSchema = z.object({
  targetEntityType: ocrTargetEntitySchema,
  documentId: z.string().uuid().optional(),
  rawText: z.string().max(100_000).optional(),
});

export const ocrConfirmPoSchema = z.object({
  jobId: z.string().uuid(),
  customerId: z.string().uuid(),
  externalPoNumber: z.string().trim().min(1).max(120),
  poDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: z.string().trim().min(3).max(10).default("IDR"),
  notes: z.string().max(2000).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid().optional().nullable(),
        sku: z.string().max(80).optional().nullable(),
        productName: z.string().trim().min(1).max(255),
        unit: z.string().trim().min(1).max(30).default("pcs"),
        quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
        unitPrice: z.string().regex(/^\d+(\.\d{1,2})?$/),
        taxRateId: z.string().uuid().optional().nullable(),
      }),
    )
    .min(1),
});

export const ocrConfirmTaxInvoiceSchema = z.object({
  jobId: z.string().uuid(),
  invoiceId: z.string().uuid(),
  taxInvoiceNumber: z.string().trim().min(5).max(80),
  taxInvoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dppAmount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  ppnAmount: z.string().regex(/^\d+(\.\d{1,2})?$/),
});

export const ocrRejectJobSchema = z.object({
  jobId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
});

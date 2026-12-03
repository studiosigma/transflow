import { z } from "zod";

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tax Invoice Date must use YYYY-MM-DD format.");

const optionalTextSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const taxInvoiceUploadSchema = z.object({
  invoiceId: z.string().uuid("Select a valid finalized Invoice."),
  taxInvoiceNumber: z
    .string()
    .trim()
    .min(5, "Tax Invoice number (NSFP / Nomor Faktur Pajak) is required.")
    .max(60),
  taxInvoiceDate: isoDateSchema,
  dpp: z.coerce
    .number()
    .min(0, "DPP (Tax Base) cannot be negative.")
    .max(1_000_000_000_000),
  ppn: z.coerce
    .number()
    .min(0, "PPN (VAT) cannot be negative.")
    .max(1_000_000_000_000),
  taxRatePercent: z.coerce
    .number()
    .min(0)
    .max(100)
    .default(11),
  replaceExistingActive: z.boolean().default(false),
  notes: optionalTextSchema(1000),
});

export const taxInvoiceCancelSchema = z.object({
  taxInvoiceId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(5, "Cancellation reason (at least 5 characters) is required.")
    .max(500),
});

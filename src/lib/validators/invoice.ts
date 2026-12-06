import { z } from "zod";
import type {
  AdjustmentNoteStatus,
  DiscountType,
  InvoiceStatus,
  ProformaStatus,
} from "@/types/domain";

const DISCOUNT_TYPES: readonly [DiscountType, ...DiscountType[]] = [
  "none",
  "percentage",
  "fixed_amount",
];

const PROFORMA_STATUSES: readonly [ProformaStatus, ...ProformaStatus[]] = [
  "draft",
  "issued",
  "converted",
  "cancelled",
];

const INVOICE_STATUSES: readonly [InvoiceStatus, ...InvoiceStatus[]] = [
  "draft",
  "issued",
  "partially_paid",
  "paid",
  "overdue",
  "cancelled",
];

const ADJUSTMENT_STATUSES: readonly [
  AdjustmentNoteStatus,
  ...AdjustmentNoteStatus[],
] = ["draft", "issued", "applied", "cancelled"];

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.");

const optionalTextSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalUuidSchema = z
  .string()
  .uuid()
  .optional()
  .nullable()
  .or(z.literal(""))
  .transform((v) => (v && v.length > 0 ? v : null));

export const proformaLineInputSchema = z.object({
  purchaseOrderItemId: z.string().uuid(),
  quantity: z.coerce
    .number()
    .positive("Quantity must be greater than zero.")
    .max(1_000_000_000),
  unitPrice: z.coerce.number().min(0).optional(),
  discountType: z.enum(DISCOUNT_TYPES).default("none"),
  discountValue: z.coerce.number().min(0).default(0),
  taxRateId: optionalUuidSchema,
  notes: optionalTextSchema(300),
});

export const proformaCreateSchema = z.object({
  purchaseOrderId: z.string().uuid("Select a valid Customer PO."),
  salesOrderId: optionalUuidSchema,
  issueDate: isoDateSchema,
  dueDate: isoDateSchema,
  paymentTermsLabel: optionalTextSchema(100),
  headerDiscountType: z.enum(DISCOUNT_TYPES).default("none"),
  headerDiscountValue: z.coerce.number().min(0).default(0),
  initialStatus: z.enum(["draft", "issued"]).default("issued"),
  notes: optionalTextSchema(2000),
  items: z
    .array(proformaLineInputSchema)
    .min(1, "Proforma Invoice must contain at least one item.")
    .max(200),
});

export const proformaTransitionSchema = z.object({
  proformaId: z.string().uuid(),
  nextStatus: z.enum(PROFORMA_STATUSES),
  reason: optionalTextSchema(500),
});

export const convertProformaSchema = z.object({
  proformaId: z.string().uuid(),
  invoiceDate: isoDateSchema,
  dueDate: isoDateSchema.optional().nullable(),
  initialStatus: z.enum(["draft", "issued"]).default("draft"),
  isOverride: z.boolean().default(false),
  overrideReason: optionalTextSchema(500),
  notes: optionalTextSchema(2000),
});

export const invoiceLineInputSchema = z.object({
  purchaseOrderItemId: z.string().uuid(),
  deliveryOrderItemId: optionalUuidSchema,
  bastItemId: optionalUuidSchema,
  proformaInvoiceItemId: optionalUuidSchema,
  quantity: z.coerce
    .number()
    .positive("Invoice quantity must be greater than zero.")
    .max(1_000_000_000),
  unitPrice: z.coerce.number().min(0).optional(),
  discountType: z.enum(DISCOUNT_TYPES).optional(),
  discountValue: z.coerce.number().min(0).optional(),
  taxRateId: optionalUuidSchema,
  notes: optionalTextSchema(300),
});

export const invoiceCreateSchema = z
  .object({
    purchaseOrderId: z.string().uuid("Select a valid Customer PO."),
    salesOrderId: optionalUuidSchema,
    deliveryOrderId: optionalUuidSchema,
    bastId: optionalUuidSchema,
    proformaInvoiceId: optionalUuidSchema,
    reissuedFromInvoiceId: optionalUuidSchema,
    customerContactId: optionalUuidSchema,
    invoiceDate: isoDateSchema,
    dueDate: isoDateSchema.optional().nullable(),
    paymentTermsLabel: optionalTextSchema(100),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
    headerDiscountType: z.enum(DISCOUNT_TYPES).optional(),
    headerDiscountValue: z.coerce.number().min(0).optional(),
    pph23RatePercent: z.coerce.number().min(0).max(100).default(0),
    pph23Amount: z.coerce.number().min(0).optional().nullable(),
    initialStatus: z.enum(["draft", "issued"]).default("draft"),
    isOverride: z.boolean().default(false),
    overrideReason: optionalTextSchema(500),
    notes: optionalTextSchema(2000),
    items: z
      .array(invoiceLineInputSchema)
      .min(1, "Invoice must contain at least one item.")
      .max(200),
  })
  .superRefine((val, ctx) => {
    if (
      val.isOverride &&
      (!val.overrideReason || val.overrideReason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["overrideReason"],
        message:
          "Override reason (at least 5 characters) is mandatory when overriding quantity or price.",
      });
    }
  });

export const invoiceUpdateDraftSchema = invoiceCreateSchema.safeExtend({
  invoiceId: z.string().uuid(),
});

export const invoiceTransitionSchema = z.object({
  invoiceId: z.string().uuid(),
  nextStatus: z.enum(INVOICE_STATUSES),
  reason: optionalTextSchema(500),
});

export const adjustmentLineInputSchema = z.object({
  invoiceItemId: optionalUuidSchema,
  productId: optionalUuidSchema,
  skuSnapshot: z.string().trim().min(1).max(60),
  productNameSnapshot: z.string().trim().min(1).max(200),
  unitSnapshot: z.string().trim().min(1).max(40).default("unit"),
  quantity: z.coerce
    .number()
    .positive("Quantity must be greater than zero.")
    .max(1_000_000_000),
  unitPrice: z.coerce.number().min(0, "Unit price cannot be negative."),
  taxRateId: optionalUuidSchema,
  taxRatePercent: z.coerce.number().min(0).max(100).optional(),
  notes: optionalTextSchema(300),
});

export const adjustmentNoteCreateSchema = z.object({
  invoiceId: z.string().uuid("Select a valid finalized Invoice."),
  issueDate: isoDateSchema,
  reason: z
    .string()
    .trim()
    .min(5, "Adjustment reason (at least 5 characters) is required.")
    .max(500),
  initialStatus: z.enum(["draft", "issued", "applied"]).default("applied"),
  notes: optionalTextSchema(1500),
  items: z
    .array(adjustmentLineInputSchema)
    .min(1, "Adjustment note must contain at least one item.")
    .max(200),
});

export const adjustmentTransitionSchema = z.object({
  noteId: z.string().uuid(),
  nextStatus: z.enum(ADJUSTMENT_STATUSES),
  reason: optionalTextSchema(500),
});

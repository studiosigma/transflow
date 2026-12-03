import { z } from "zod";
import type { DiscountType, PoStatus } from "@/types/domain";

const DISCOUNT_TYPES: readonly [DiscountType, ...DiscountType[]] = [
  "none",
  "percentage",
  "fixed_amount",
];

const PO_STATUSES: readonly [PoStatus, ...PoStatus[]] = [
  "received",
  "verified",
  "processing",
  "partial",
  "completed",
  "cancelled",
];

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.");

const optionalIsoDateSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), {
    message: "Date must use YYYY-MM-DD format.",
  });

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

export const poLineInputSchema = z.object({
  productId: z.string().uuid("Select a valid product or service."),
  quantity: z.coerce
    .number()
    .positive("Quantity must be greater than zero.")
    .max(1_000_000_000),
  unitPrice: z.coerce
    .number()
    .min(0, "Unit price cannot be negative.")
    .max(999_999_999_999),
  discountType: z.enum(DISCOUNT_TYPES).default("none"),
  discountValue: z.coerce
    .number()
    .min(0, "Discount value cannot be negative.")
    .default(0),
  taxRateId: optionalUuidSchema,
  descriptionOverride: optionalTextSchema(500),
  notes: optionalTextSchema(300),
});

const poCommonFields = {
  externalPoNumber: optionalTextSchema(80),
  customerId: z.string().uuid("Select a valid customer."),
  customerContactId: optionalUuidSchema,
  poDate: isoDateSchema,
  expectedDeliveryDate: optionalIsoDateSchema,
  shippingAddress: z
    .string()
    .trim()
    .min(5, "Shipping address is required.")
    .max(400),
  billingAddress: optionalTextSchema(400),
  paymentTermsLabel: z.string().trim().min(2).max(40),
  paymentTermsDays: z.coerce.number().int().min(0).max(365),
  currency: z.string().trim().length(3).default("IDR"),
  headerDiscountType: z.enum(DISCOUNT_TYPES).default("none"),
  headerDiscountValue: z.coerce.number().min(0).default(0),
  notes: optionalTextSchema(2000),
  items: z
    .array(poLineInputSchema)
    .min(1, "Customer PO must contain at least one line item.")
    .max(200),
};

function validatePoDates(
  val: { poDate: string; expectedDeliveryDate: string | null },
  ctx: z.RefinementCtx,
): void {
  if (val.expectedDeliveryDate && val.expectedDeliveryDate < val.poDate) {
    ctx.addIssue({
      code: "custom",
      path: ["expectedDeliveryDate"],
      message: "Expected delivery date cannot be earlier than PO date.",
    });
  }
}

export const purchaseOrderCreateSchema = z
  .object(poCommonFields)
  .superRefine(validatePoDates);

export const purchaseOrderUpdateSchema = z
  .object({
    ...poCommonFields,
    id: z.string().uuid(),
  })
  .superRefine(validatePoDates);

export const convertQuotationToPoSchema = z
  .object({
    quotationId: z.string().uuid(),
    externalPoNumber: optionalTextSchema(80),
    poDate: isoDateSchema,
    expectedDeliveryDate: optionalIsoDateSchema,
    shippingAddress: optionalTextSchema(400),
    billingAddress: optionalTextSchema(400),
    notes: optionalTextSchema(2000),
  })
  .superRefine(validatePoDates);

export const purchaseOrderStatusTransitionSchema = z.object({
  purchaseOrderId: z.string().uuid(),
  nextStatus: z.enum(PO_STATUSES),
  reason: optionalTextSchema(500),
});

import { z } from "zod";
import type { DiscountType, QuotationStatus } from "@/types/domain";

const DISCOUNT_TYPES: readonly [DiscountType, ...DiscountType[]] = [
  "none",
  "percentage",
  "fixed_amount",
];

const QUOTATION_STATUSES: readonly [QuotationStatus, ...QuotationStatus[]] = [
  "draft",
  "sent",
  "negotiation",
  "approved",
  "rejected",
  "expired",
];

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

export const quotationLineInputSchema = z.object({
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

const quotationCommonFields = {
  customerId: z.string().uuid("Select a valid customer."),
  customerContactId: optionalUuidSchema,
  quotationDate: isoDateSchema,
  validUntil: isoDateSchema,
  paymentTermsLabel: z.string().trim().min(2).max(40),
  paymentTermsDays: z.coerce.number().int().min(0).max(365),
  currency: z.string().trim().length(3).default("IDR"),
  headerDiscountType: z.enum(DISCOUNT_TYPES).default("none"),
  headerDiscountValue: z.coerce.number().min(0).default(0),
  termsAndConditions: optionalTextSchema(4000),
  notes: optionalTextSchema(2000),
  items: z
    .array(quotationLineInputSchema)
    .min(1, "Quotation must contain at least one line item.")
    .max(200),
};

function validateQuotationDates(
  val: { quotationDate: string; validUntil: string },
  ctx: z.RefinementCtx,
): void {
  if (val.validUntil < val.quotationDate) {
    ctx.addIssue({
      code: "custom",
      path: ["validUntil"],
      message: "Valid Until date cannot be earlier than Quotation Date.",
    });
  }
}

export const quotationCreateSchema = z
  .object(quotationCommonFields)
  .superRefine(validateQuotationDates);

export const quotationUpdateSchema = z
  .object({
    ...quotationCommonFields,
    id: z.string().uuid(),
  })
  .superRefine(validateQuotationDates);

export const quotationStatusTransitionSchema = z.object({
  quotationId: z.string().uuid(),
  nextStatus: z.enum(QUOTATION_STATUSES),
  reason: optionalTextSchema(500),
});

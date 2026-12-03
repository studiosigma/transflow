import { z } from "zod";
import type { CustomerTaxStatus } from "@/types/domain";

const CUSTOMER_TAX_STATUSES: readonly [
  CustomerTaxStatus,
  ...CustomerTaxStatus[],
] = ["pkp", "non_pkp", "exempt", "export"];

/**
 * Normalizes and validates Indonesian NPWP (15-digit legacy format or 16-digit NIK/NPWP16).
 */
export function isValidNpwp(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length === 15 || digits.length === 16;
}

const optionalNpwpSchema = z
  .string()
  .trim()
  .max(40)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || isValidNpwp(v), {
    message:
      "NPWP must contain 15 or 16 digits (e.g. 01.234.567.8-901.000 or 16-digit NPWP).",
  });

const optionalEmailSchema = z
  .string()
  .trim()
  .max(160)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || z.string().email().safeParse(v).success, {
    message: "Enter a valid email address.",
  });

const optionalTextSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const customerContactInputSchema = z.object({
  name: z.string().trim().min(2, "PIC name is required.").max(120),
  position: optionalTextSchema(100),
  email: optionalEmailSchema,
  phone: optionalTextSchema(40),
  isPrimary: z.boolean().default(false),
  notes: optionalTextSchema(500),
});

export const customerContactUpdateSchema = customerContactInputSchema.extend({
  id: z.string().uuid(),
  customerId: z.string().uuid(),
  isActive: z.boolean().default(true),
});

const customerCommonFields = {
  companyName: z
    .string()
    .trim()
    .min(2, "Company name is required.")
    .max(180),
  companyType: z.string().trim().min(1).max(30).default("PT"),
  address: z.string().trim().min(5, "Primary address is required.").max(400),
  billingAddress: optionalTextSchema(400),
  shippingAddress: optionalTextSchema(400),
  npwp: optionalNpwpSchema,
  nib: optionalTextSchema(40),
  email: optionalEmailSchema,
  phone: optionalTextSchema(40),
  website: optionalTextSchema(160),
  defaultPaymentTermsDays: z.coerce
    .number()
    .int()
    .min(0, "Payment terms cannot be negative.")
    .max(365, "Payment terms cannot exceed 365 days."),
  paymentTermsLabel: z
    .string()
    .trim()
    .min(2, "Payment terms label is required.")
    .max(40)
    .default("NET 30"),
  taxStatus: z.enum(CUSTOMER_TAX_STATUSES).default("pkp"),
  notes: optionalTextSchema(1000),
};

function enforcePkpNpwpRule(
  val: { taxStatus: CustomerTaxStatus; npwp: string | null },
  ctx: z.RefinementCtx,
): void {
  if (val.taxStatus === "pkp" && !val.npwp) {
    ctx.addIssue({
      code: "custom",
      path: ["npwp"],
      message: "NPWP is required for PKP corporate customers.",
    });
  }
}

export const customerCreateSchema = z
  .object({
    ...customerCommonFields,
    customerCode: z
      .string()
      .trim()
      .max(32)
      .optional()
      .transform((v) => (v && v.length > 0 ? v.toUpperCase() : ""))
      .refine((v) => v === "" || /^[A-Z0-9_-]+$/.test(v), {
        message:
          "Customer code may only contain letters, numbers, dashes, and underscores.",
      }),
    primaryPic: customerContactInputSchema.optional(),
  })
  .superRefine(enforcePkpNpwpRule);

export const customerUpdateSchema = z
  .object({
    ...customerCommonFields,
    id: z.string().uuid(),
    customerCode: z
      .string()
      .trim()
      .min(2, "Customer code is required.")
      .max(32)
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z0-9_-]+$/.test(v), {
        message:
          "Customer code may only contain letters, numbers, dashes, and underscores.",
      }),
  })
  .superRefine(enforcePkpNpwpRule);

export const customerArchiveSchema = z.object({
  customerId: z.string().uuid(),
  archive: z.boolean(),
  reason: optionalTextSchema(300),
});

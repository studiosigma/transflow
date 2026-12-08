import { z } from "zod";
import type { ProductItemType, ProductTaxCategory } from "@/types/domain";

const PRODUCT_ITEM_TYPES: readonly [ProductItemType, ...ProductItemType[]] = [
  "goods",
  "service",
];

const PRODUCT_TAX_CATEGORIES: readonly [
  ProductTaxCategory,
  ...ProductTaxCategory[],
] = ["taxable", "exempt", "zero_rated"];

const optionalTextSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.");

export const productCategoryCreateSchema = z.object({
  parentId: z.string().uuid().optional().nullable(),
  code: z
    .string()
    .trim()
    .min(2, "Category code is required.")
    .max(24)
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9_-]+$/.test(v), {
      message:
        "Category code may only contain letters, numbers, dashes, and underscores.",
    }),
  name: z.string().trim().min(2, "Category name is required.").max(100),
  description: optionalTextSchema(300),
});

export const productCategoryUpdateSchema = productCategoryCreateSchema.extend({
  id: z.string().uuid(),
  isActive: z.boolean().default(true),
});

const productMetadataFields = {
  categoryId: z
    .string()
    .uuid()
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform((v) => (v && v.length > 0 ? v : null)),
  sku: z
    .string()
    .trim()
    .min(2, "SKU is required.")
    .max(48)
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9._-]+$/.test(v), {
      message:
        "SKU may only contain letters, numbers, dots, dashes, and underscores.",
    }),
  name: z.string().trim().min(2, "Product name is required.").max(180),
  brand: optionalTextSchema(80),
  description: optionalTextSchema(1000),
  unit: z.string().trim().min(1, "Unit is required.").max(24).default("unit"),
  itemType: z.enum(PRODUCT_ITEM_TYPES).default("goods"),
  taxCategory: z.enum(PRODUCT_TAX_CATEGORIES).default("taxable"),
  defaultTaxRateId: z
    .string()
    .uuid()
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform((v) => (v && v.length > 0 ? v : null)),
  isActive: z.boolean().default(true),
};

export const productCreateSchema = z.object({
  ...productMetadataFields,
  sku: z
    .string()
    .trim()
    .max(48)
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform((v) => (v && v.length > 0 ? v.toUpperCase() : null))
    .refine((v) => v === null || (v.length >= 2 && /^[A-Z0-9._-]+$/.test(v)), {
      message:
        "SKU must be at least 2 characters and may only contain letters, numbers, dots, dashes, and underscores.",
    }),
  currency: z.string().trim().length(3).default("IDR"),
  costPrice: z.coerce
    .number()
    .min(0, "Cost price cannot be negative.")
    .max(999_999_999_999),
  sellingPrice: z.coerce
    .number()
    .min(0, "Selling price cannot be negative.")
    .max(999_999_999_999),
  effectiveDate: isoDateSchema.optional(),
  initialPriceReason: optionalTextSchema(300),
});

export const productUpdateSchema = z.object({
  ...productMetadataFields,
  id: z.string().uuid(),
});

export const productPriceUpdateSchema = z.object({
  productId: z.string().uuid(),
  currency: z.string().trim().length(3).default("IDR"),
  costPrice: z.coerce
    .number()
    .min(0, "Cost price cannot be negative.")
    .max(999_999_999_999),
  sellingPrice: z.coerce
    .number()
    .min(0, "Selling price cannot be negative.")
    .max(999_999_999_999),
  effectiveDate: isoDateSchema,
  reason: z
    .string()
    .trim()
    .min(3, "Provide a reason for the price change (min 3 characters).")
    .max(300),
});

export const productArchiveSchema = z.object({
  productId: z.string().uuid(),
  archive: z.boolean(),
  reason: optionalTextSchema(300),
});

import { z } from "zod";
import type { PurchaseRequestStatus, SalesOrderStatus } from "@/types/domain";

const SO_STATUSES: readonly [SalesOrderStatus, ...SalesOrderStatus[]] = [
  "draft",
  "confirmed",
  "processing",
  "completed",
  "cancelled",
];

const PR_STATUSES: readonly [
  PurchaseRequestStatus,
  ...PurchaseRequestStatus[],
] = ["draft", "submitted", "approved", "ordered", "received", "cancelled"];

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

export const soLineSelectionSchema = z.object({
  purchaseOrderItemId: z.string().uuid(),
  quantity: z.coerce.number().positive("Quantity must be greater than zero."),
  notes: optionalTextSchema(300),
});

export const salesOrderCreateSchema = z
  .object({
    purchaseOrderId: z.string().uuid("Select a verified Customer PO."),
    soDate: isoDateSchema,
    expectedDeliveryDate: optionalIsoDateSchema,
    shippingAddress: optionalTextSchema(400),
    notes: optionalTextSchema(2000),
    items: z.array(soLineSelectionSchema).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.expectedDeliveryDate && val.expectedDeliveryDate < val.soDate) {
      ctx.addIssue({
        code: "custom",
        path: ["expectedDeliveryDate"],
        message: "Expected delivery date cannot precede SO date.",
      });
    }
  });

export const salesOrderStatusTransitionSchema = z.object({
  salesOrderId: z.string().uuid(),
  nextStatus: z.enum(SO_STATUSES),
  reason: optionalTextSchema(500),
});

export const prLineInputSchema = z.object({
  purchaseOrderItemId: z.string().uuid(),
  salesOrderItemId: optionalUuidSchema,
  quantity: z.coerce.number().positive("PR quantity must be greater than zero."),
  estimatedUnitCost: z.coerce.number().min(0).optional(),
  notes: optionalTextSchema(300),
});

export const purchaseRequestCreateSchema = z
  .object({
    purchaseOrderId: z.string().uuid("Select a valid Customer PO."),
    salesOrderId: optionalUuidSchema,
    prDate: isoDateSchema,
    requiredDate: optionalIsoDateSchema,
    supplierName: optionalTextSchema(160),
    supplierContact: optionalTextSchema(160),
    notes: optionalTextSchema(2000),
    items: z
      .array(prLineInputSchema)
      .min(1, "Purchase Request requires at least one item.")
      .max(200),
  })
  .superRefine((val, ctx) => {
    if (val.requiredDate && val.requiredDate < val.prDate) {
      ctx.addIssue({
        code: "custom",
        path: ["requiredDate"],
        message: "Required date cannot be earlier than PR date.",
      });
    }
  });

export const purchaseRequestStatusTransitionSchema = z.object({
  purchaseRequestId: z.string().uuid(),
  nextStatus: z.enum(PR_STATUSES),
  supplierName: optionalTextSchema(160),
  supplierContact: optionalTextSchema(160),
  reason: optionalTextSchema(500),
});

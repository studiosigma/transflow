import { z } from "zod";
import type { DeliveryStatus } from "@/types/domain";

const DELIVERY_STATUSES: readonly [DeliveryStatus, ...DeliveryStatus[]] = [
  "draft",
  "prepared",
  "delivered",
  "partial",
  "completed",
  "cancelled",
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

export const deliveryLineInputSchema = z.object({
  purchaseOrderItemId: z.string().uuid(),
  salesOrderItemId: optionalUuidSchema,
  quantity: z.coerce
    .number()
    .positive("Delivery quantity must be greater than zero.")
    .max(1_000_000_000),
  notes: optionalTextSchema(300),
});

export const deliveryOrderCreateSchema = z
  .object({
    purchaseOrderId: z.string().uuid("Select a valid Customer PO."),
    salesOrderId: optionalUuidSchema,
    deliveryDate: isoDateSchema,
    shippingAddress: optionalTextSchema(400),
    driverName: optionalTextSchema(100),
    vehicleNumber: optionalTextSchema(40),
    expeditionName: optionalTextSchema(120),
    trackingNumber: optionalTextSchema(80),
    initialStatus: z
      .enum(["draft", "prepared", "delivered"])
      .default("prepared"),
    isOverride: z.boolean().default(false),
    overrideReason: optionalTextSchema(500),
    notes: optionalTextSchema(2000),
    items: z
      .array(deliveryLineInputSchema)
      .min(1, "Surat Jalan must contain at least one item.")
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
          "Override reason (min 5 characters) is mandatory when exceeding remaining PO quantity.",
      });
    }
  });

export const deliveryStatusTransitionSchema = z.object({
  deliveryOrderId: z.string().uuid(),
  nextStatus: z.enum(DELIVERY_STATUSES),
  reason: optionalTextSchema(500),
});

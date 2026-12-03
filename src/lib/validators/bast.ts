import { z } from "zod";
import type {
  BastStatus,
  DeliveryReceiptKind,
  DeliveryReceiptStatus,
} from "@/types/domain";

const BAST_STATUSES: readonly [BastStatus, ...BastStatus[]] = [
  "draft",
  "issued",
  "signed",
  "completed",
  "cancelled",
];

const DELIVERY_RECEIPT_KINDS: readonly [
  DeliveryReceiptKind,
  ...DeliveryReceiptKind[],
] = ["goods", "document"];

const DELIVERY_RECEIPT_STATUSES: readonly [
  DeliveryReceiptStatus,
  ...DeliveryReceiptStatus[],
] = ["draft", "confirmed", "cancelled"];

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

export const bastLineInputSchema = z.object({
  deliveryOrderItemId: optionalUuidSchema,
  purchaseOrderItemId: z.string().uuid(),
  quantity: z.coerce
    .number()
    .positive("BAST quantity must be greater than zero.")
    .max(1_000_000_000),
  conditionNotes: optionalTextSchema(300),
});

export const bastCreateSchema = z.object({
  purchaseOrderId: optionalUuidSchema,
  salesOrderId: optionalUuidSchema,
  deliveryOrderId: optionalUuidSchema,
  bastDate: isoDateSchema,
  handoverLocation: optionalTextSchema(300),
  receiverName: z
    .string()
    .trim()
    .min(2, "Receiver name must be at least 2 characters.")
    .max(120),
  receiverPosition: optionalTextSchema(120),
  receiverPhone: optionalTextSchema(40),
  issuerName: optionalTextSchema(120),
  issuerPosition: optionalTextSchema(120),
  initialStatus: z.enum(["draft", "issued"]).default("issued"),
  notes: optionalTextSchema(2000),
  items: z
    .array(bastLineInputSchema)
    .min(1, "BAST must contain at least one item.")
    .max(200),
});

export const bastUpdateSchema = z.object({
  bastId: z.string().uuid(),
  bastDate: isoDateSchema,
  handoverLocation: optionalTextSchema(300),
  receiverName: z
    .string()
    .trim()
    .min(2, "Receiver name must be at least 2 characters.")
    .max(120),
  receiverPosition: optionalTextSchema(120),
  receiverPhone: optionalTextSchema(40),
  issuerName: optionalTextSchema(120),
  issuerPosition: optionalTextSchema(120),
  notes: optionalTextSchema(2000),
});

export const bastStatusTransitionSchema = z.object({
  bastId: z.string().uuid(),
  nextStatus: z.enum(BAST_STATUSES),
  reason: optionalTextSchema(500),
});

export const deliveryReceiptCreateSchema = z.object({
  receiptKind: z.enum(DELIVERY_RECEIPT_KINDS).default("goods"),
  purchaseOrderId: z.string().uuid("Select a valid Customer PO."),
  deliveryOrderId: optionalUuidSchema,
  bastId: optionalUuidSchema,
  invoiceId: optionalUuidSchema,
  receivedDate: isoDateSchema,
  receiverName: z
    .string()
    .trim()
    .min(2, "Receiver name must be at least 2 characters.")
    .max(120),
  receiverPosition: optionalTextSchema(120),
  initialStatus: z.enum(["draft", "confirmed"]).default("confirmed"),
  notes: optionalTextSchema(1500),
});

export const deliveryReceiptStatusTransitionSchema = z.object({
  deliveryReceiptId: z.string().uuid(),
  nextStatus: z.enum(DELIVERY_RECEIPT_STATUSES),
  reason: optionalTextSchema(500),
});

import { z } from "zod";
import type { PaymentMethod, PaymentStatus } from "@/types/domain";

const PAYMENT_METHODS: readonly [PaymentMethod, ...PaymentMethod[]] = [
  "bank_transfer",
  "virtual_account",
  "cheque",
  "giro",
  "cash",
  "other",
];

const PAYMENT_STATUSES: readonly [PaymentStatus, ...PaymentStatus[]] = [
  "pending",
  "confirmed",
  "reversed",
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

export const paymentRecordSchema = z.object({
  invoiceId: z.string().uuid("Select a valid finalized Invoice."),
  paymentDate: isoDateSchema,
  amount: z.coerce
    .number()
    .positive("Payment amount must be greater than zero.")
    .max(1_000_000_000_000),
  paymentMethod: z.enum(PAYMENT_METHODS).default("bank_transfer"),
  bankName: optionalTextSchema(120),
  bankAccount: optionalTextSchema(80),
  referenceNumber: optionalTextSchema(100),
  initialStatus: z.enum(["pending", "confirmed"]).default("confirmed"),
  autoIssueKwitansi: z.boolean().default(false),
  issuerName: optionalTextSchema(120),
  issuerPosition: optionalTextSchema(120),
  notes: optionalTextSchema(1500),
});

export const paymentStatusTransitionSchema = z.object({
  paymentId: z.string().uuid(),
  nextStatus: z.enum(PAYMENT_STATUSES),
  reason: optionalTextSchema(500),
});

export const receiptIssueSchema = z.object({
  paymentId: z.string().uuid("Select a confirmed payment."),
  receiptDate: isoDateSchema.optional(),
  paymentPurpose: optionalTextSchema(500),
  issuerName: optionalTextSchema(120),
  issuerPosition: optionalTextSchema(120),
  notes: optionalTextSchema(1000),
});

export const receiptCancelSchema = z.object({
  receiptId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(5, "Cancellation reason (at least 5 characters) is required.")
    .max(500),
});

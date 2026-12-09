import { z } from "zod";
import { ALL_PERMISSION_KEYS, ALL_USER_ROLES } from "@/lib/auth/permissions";
import type { NumberSequenceType } from "@/types/domain";

const NUMBER_SEQUENCE_TYPES: readonly [
  NumberSequenceType,
  ...NumberSequenceType[],
] = [
  "QT",
  "PO",
  "SO",
  "PR",
  "SJ",
  "BAST",
  "DR",
  "PI",
  "INV",
  "PAY",
  "KW",
  "CN",
  "DN",
];

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

export const bootstrapSetupSchema = z.object({
  companyCode: z
    .string()
    .trim()
    .min(2, "Company code must be at least 2 characters.")
    .max(32)
    .regex(
      /^[A-Z0-9_-]+$/i,
      "Company code may only contain letters, numbers, dashes, and underscores.",
    ),
  companyName: z.string().trim().min(2, "Company name is required.").max(150),
  legalName: z.string().trim().max(180).optional().default(""),
  npwp: z.string().trim().max(40).optional().default(""),
  defaultCurrency: z.string().trim().length(3).default("IDR"),
  adminFullName: z
    .string()
    .trim()
    .min(2, "Administrator full name is required.")
    .max(120),
  adminEmail: z.string().trim().email("Enter a valid admin email address."),
  adminPassword: z
    .string()
    .min(8, "Admin password must be at least 8 characters.")
    .max(128),
});

export const bankAccountSchema = z.object({
  bankName: z.string().trim().min(1, "Bank name is required.").max(80),
  accountNumber: z
    .string()
    .trim()
    .min(3, "Account number is required.")
    .max(50),
  accountHolder: z
    .string()
    .trim()
    .min(2, "Account holder is required.")
    .max(120),
  branch: z.string().trim().max(80).optional(),
});

export const companyProfileSchema = z.object({
  name: z.string().trim().min(2, "Company name is required.").max(150),
  legalName: z.string().trim().max(180).nullable().optional(),
  npwp: z.string().trim().max(40).nullable().optional(),
  nib: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  province: z.string().trim().max(80).nullable().optional(),
  postalCode: z.string().trim().max(20).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z
    .string()
    .trim()
    .email("Enter a valid company email.")
    .or(z.literal(""))
    .nullable()
    .optional(),
  website: z.string().trim().max(160).nullable().optional(),
  defaultCurrency: z.string().trim().length(3).default("IDR"),
  signatoryName: z.string().trim().max(120).nullable().optional(),
  signatoryTitle: z.string().trim().max(120).nullable().optional(),
  bankAccounts: z.array(bankAccountSchema).default([]),
});

export const companySettingsSchema = z.object({
  defaultTaxRateId: z.string().uuid().nullable().optional(),
  defaultPaymentTermsDays: z.coerce
    .number()
    .int()
    .min(0, "Payment terms cannot be negative.")
    .max(365),
  requireDeliveryBeforeInvoice: z.boolean(),
  allowOverDeliveryWithOverride: z.boolean(),
  allowOverInvoiceWithOverride: z.boolean(),
  taxCalculationMode: z.enum(["line_sum", "header_net"]),
  invoiceDueReminderDays: z
    .array(z.coerce.number().int().min(0).max(90))
    .min(1, "Provide at least one due reminder day."),
  poUnprocessedReminderDays: z.coerce.number().int().min(0).max(60),
  bastMissingReminderDays: z.coerce.number().int().min(0).max(60),
  fakturPajakMissingReminderDays: z.coerce.number().int().min(0).max(60),
});

export const taxRateCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .regex(/^[A-Z0-9_-]+$/i, "Tax code must be alphanumeric/dash/underscore."),
  name: z.string().trim().min(2).max(80),
  ratePercent: z.coerce
    .number()
    .min(0, "Tax rate cannot be negative.")
    .max(100, "Tax rate cannot exceed 100%."),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const taxRateUpdateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  ratePercent: z.coerce.number().min(0).max(100),
  isDefault: z.boolean(),
  isActive: z.boolean(),
});

export const documentSequenceUpdateSchema = z.object({
  sequenceType: z.enum(NUMBER_SEQUENCE_TYPES),
  fiscalYear: z.coerce.number().int().min(0).max(2100),
  prefix: z
    .string()
    .trim()
    .min(1, "Prefix is required.")
    .max(16)
    .regex(/^[A-Z0-9_-]+$/i, "Prefix may only contain A-Z, 0-9, -, _."),
  formatTemplate: z
    .string()
    .trim()
    .min(5)
    .max(64)
    .refine(
      (val) => /\{SEQ(?::\d+)?\}/.test(val),
      "Format template must include {SEQ} or {SEQ:N} placeholder.",
    ),
  paddingLength: z.coerce.number().int().min(3).max(10),
  resetYearly: z.boolean(),
});

export const createCompanyUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email("Enter a valid user email address."),
  phone: z.string().trim().max(40).optional().default(""),
  role: z.enum(ALL_USER_ROLES),
  temporaryPassword: z
    .string()
    .min(8, "Temporary password must be at least 8 characters.")
    .max(128),
});

export const updateCompanyUserRoleSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(ALL_USER_ROLES),
  reason: z.string().trim().max(300).optional(),
});

export const updateCompanyUserNameSchema = z.object({
  userId: z.string().uuid(),
  fullName: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  jobTitle: z.string().trim().max(120).optional().nullable(),
});

export const toggleCompanyUserActiveSchema = z.object({
  userId: z.string().uuid(),
  isActive: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

export const updateRolePermissionSchema = z.object({
  role: z.enum(ALL_USER_ROLES),
  permissionKey: z.enum(ALL_PERMISSION_KEYS),
  isAllowed: z.boolean(),
});

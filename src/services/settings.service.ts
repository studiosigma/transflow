import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ALL_PERMISSION_KEYS,
  ALL_USER_ROLES,
  assertPermission,
  resolveEffectivePermissions,
} from "@/lib/auth/permissions";
import { roundMoney } from "@/lib/decimal/money";
import {
  DomainError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  bootstrapSetupSchema,
  companyProfileSchema,
  companySettingsSchema,
  createCompanyUserSchema,
  taxRateCreateSchema,
  taxRateUpdateSchema,
  toggleCompanyUserActiveSchema,
  updateCompanyUserNameSchema,
  updateCompanyUserRoleSchema,
  updateRolePermissionSchema,
} from "@/lib/validators/settings";
import { recordAuditLog } from "@/services/audit.service";
import { SEQUENCE_TYPE_CATALOG } from "@/services/numbering.service";
import { uploadDocumentRecord } from "@/services/storage.service";
import type {
  AuthenticatedUserProfile,
  BankAccountInfo,
  CompanyProfile,
  CompanySettings,
  PermissionKey,
  RolePermissionOverride,
  TaxCalculationMode,
  TaxRate,
  UserRole,
  UserSessionContext,
} from "@/types/domain";

interface RawSettingsRow {
  id: string;
  company_id: string;
  default_tax_rate_id: string | null;
  default_payment_terms_days: number;
  require_delivery_before_invoice: boolean;
  allow_over_delivery_with_override: boolean;
  allow_over_invoice_with_override: boolean;
  tax_calculation_mode: TaxCalculationMode;
  invoice_due_reminder_days: number[];
  po_unprocessed_reminder_days: number;
  bast_missing_reminder_days: number;
  faktur_pajak_missing_reminder_days: number;
}

interface RawTaxRateRow {
  id: string;
  company_id: string;
  code: string;
  name: string;
  rate_percent: string | number;
  is_default: boolean;
  is_active: boolean;
}

interface RawUserRow {
  id: string;
  company_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  job_title: string | null;
  signature_document_id: string | null;
  role: UserRole;
  is_active: boolean;
}

interface RawCompanyRow {
  id: string;
  code: string;
  name: string;
  legal_name: string | null;
  npwp: string | null;
  nib: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  postal_code: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  default_currency: string;
  bank_accounts: BankAccountInfo[] | null;
  logo_document_id: string | null;
  signature_document_id: string | null;
  signatory_name: string | null;
  signatory_title: string | null;
  is_active: boolean;
}

interface RawPermissionRow {
  id: string;
  company_id: string | null;
  role: UserRole;
  permission_key: PermissionKey;
  is_allowed: boolean;
}

function mapSettingsRow(row: RawSettingsRow): CompanySettings {
  return {
    id: row.id,
    companyId: row.company_id,
    defaultTaxRateId: row.default_tax_rate_id,
    defaultPaymentTermsDays: row.default_payment_terms_days,
    requireDeliveryBeforeInvoice: row.require_delivery_before_invoice,
    allowOverDeliveryWithOverride: row.allow_over_delivery_with_override,
    allowOverInvoiceWithOverride: row.allow_over_invoice_with_override,
    taxCalculationMode: row.tax_calculation_mode,
    invoiceDueReminderDays: row.invoice_due_reminder_days ?? [7, 1],
    poUnprocessedReminderDays: row.po_unprocessed_reminder_days,
    bastMissingReminderDays: row.bast_missing_reminder_days,
    fakturPajakMissingReminderDays: row.faktur_pajak_missing_reminder_days,
  };
}

function mapTaxRateRow(row: RawTaxRateRow): TaxRate {
  return {
    id: row.id,
    companyId: row.company_id,
    code: row.code,
    name: row.name,
    ratePercent: String(row.rate_percent),
    isDefault: row.is_default,
    isActive: row.is_active,
  };
}

function mapUserRow(row: RawUserRow): AuthenticatedUserProfile {
  return {
    id: row.id,
    companyId: row.company_id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    jobTitle: row.job_title,
    signatureDocumentId: row.signature_document_id,
    role: row.role,
    isActive: row.is_active,
  };
}

function mapCompanyRow(row: RawCompanyRow): CompanyProfile {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    legalName: row.legal_name,
    npwp: row.npwp,
    nib: row.nib,
    address: row.address,
    city: row.city,
    province: row.province,
    postalCode: row.postal_code,
    phone: row.phone,
    email: row.email,
    website: row.website,
    defaultCurrency: row.default_currency,
    bankAccounts: Array.isArray(row.bank_accounts) ? row.bank_accounts : [],
    logoDocumentId: row.logo_document_id,
    signatureDocumentId: row.signature_document_id,
    signatoryName: row.signatory_name,
    signatoryTitle: row.signatory_title,
    isActive: row.is_active,
  };
}

/**
 * Pure guard ensuring a company never loses its final active Admin user.
 */
export function assertCompanyRetainsActiveAdmin(
  companyUsers: readonly Pick<
    AuthenticatedUserProfile,
    "id" | "role" | "isActive"
  >[],
  targetUserId: string,
  nextRole: UserRole,
  nextIsActive: boolean,
): void {
  const remainingAdmins = companyUsers.filter((u) => {
    const effectiveRole = u.id === targetUserId ? nextRole : u.role;
    const effectiveActive = u.id === targetUserId ? nextIsActive : u.isActive;
    return effectiveRole === "admin" && effectiveActive;
  });

  if (remainingAdmins.length === 0) {
    throw new ValidationError(
      "Cannot demote or deactivate the last active Administrator in the company.",
    );
  }
}

/**
 * Checks whether the database already has at least one registered user.
 */
export async function checkWorkspaceInitialized(
  supabase: SupabaseClient,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_workspace_initialized");
  if (error) {
    throw new DomainError(
      `Failed to verify workspace initialization status: ${error.message}`,
      "BOOTSTRAP_CHECK_FAILED",
      500,
    );
  }
  return Boolean(data);
}

/**
 * First-run bootstrap: creates the initial company, Admin user, tax rates, settings, and sequences.
 * Strictly rejected once any user already exists.
 */
export async function initializeWorkspaceWithAdmin(
  adminClient: SupabaseClient,
  rawInput: unknown,
): Promise<{ companyId: string; userId: string }> {
  const parsed = bootstrapSetupSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid setup input.",
    );
  }
  const input = parsed.data;

  const { count: existingUsersCount, error: countError } = await adminClient
    .from("users")
    .select("id", { count: "exact", head: true });

  if (countError) {
    throw new DomainError(
      `Failed to check existing users: ${countError.message}`,
      "BOOTSTRAP_CHECK_FAILED",
      500,
    );
  }

  if ((existingUsersCount ?? 0) > 0) {
    throw new PermissionDeniedError(
      "Workspace is already initialized. Please sign in or ask an Admin to invite you.",
    );
  }

  const { data: createdAuth, error: authCreateError } =
    await adminClient.auth.admin.createUser({
      email: input.adminEmail,
      password: input.adminPassword,
      email_confirm: true,
      user_metadata: { full_name: input.adminFullName },
    });

  if (authCreateError || !createdAuth.user) {
    throw new ValidationError(
      authCreateError?.message ?? "Failed to create initial administrator.",
    );
  }

  const authUserId = createdAuth.user.id;
  let createdCompanyId: string | null = null;

  try {
    const { data: company, error: companyErr } = await adminClient
      .from("companies")
      .insert({
        code: input.companyCode.toUpperCase(),
        name: input.companyName,
        legal_name: input.legalName || input.companyName,
        npwp: input.npwp || null,
        default_currency: input.defaultCurrency.toUpperCase(),
      })
      .select("id, name")
      .single<{ id: string; name: string }>();

    if (companyErr || !company) {
      throw new DomainError(
        `Failed to create company: ${companyErr?.message ?? "unknown"}`,
        "COMPANY_CREATE_FAILED",
        500,
      );
    }
    createdCompanyId = company.id;

    const { error: userErr } = await adminClient.from("users").insert({
      id: authUserId,
      company_id: company.id,
      full_name: input.adminFullName,
      email: input.adminEmail,
      role: "admin",
      is_active: true,
    });

    if (userErr) {
      throw new DomainError(
        `Failed to create user profile: ${userErr.message}`,
        "USER_CREATE_FAILED",
        500,
      );
    }

    const { data: defaultTax, error: taxErr } = await adminClient
      .from("tax_rates")
      .insert([
        {
          company_id: company.id,
          code: "PPN11",
          name: "PPN 11%",
          rate_percent: 11,
          is_default: true,
          is_active: true,
        },
        {
          company_id: company.id,
          code: "PPN12",
          name: "PPN 12%",
          rate_percent: 12,
          is_default: false,
          is_active: true,
        },
        {
          company_id: company.id,
          code: "NON_PPN",
          name: "Non-Taxable / PPN 0%",
          rate_percent: 0,
          is_default: false,
          is_active: true,
        },
      ])
      .select("id, is_default")
      .returns<{ id: string; is_default: boolean }[]>();

    if (taxErr || !defaultTax) {
      throw new DomainError(
        `Failed to seed default tax rates: ${taxErr?.message ?? "unknown"}`,
        "TAX_SEED_FAILED",
        500,
      );
    }

    const defaultTaxRateId =
      defaultTax.find((t) => t.is_default)?.id ?? defaultTax[0]?.id ?? null;

    const { error: settingsErr } = await adminClient.from("settings").insert({
      company_id: company.id,
      default_tax_rate_id: defaultTaxRateId,
      default_payment_terms_days: 30,
      require_delivery_before_invoice: true,
      allow_over_delivery_with_override: true,
      allow_over_invoice_with_override: true,
      tax_calculation_mode: "line_sum",
      updated_by: authUserId,
    });

    if (settingsErr) {
      throw new DomainError(
        `Failed to initialize company settings: ${settingsErr.message}`,
        "SETTINGS_SEED_FAILED",
        500,
      );
    }

    const currentYear = new Date().getUTCFullYear();
    const sequenceRows = SEQUENCE_TYPE_CATALOG.map((meta) => ({
      company_id: company.id,
      sequence_type: meta.type,
      fiscal_year: currentYear,
      prefix: meta.defaultPrefix,
      format_template: "{PREFIX}-{YYYY}-{SEQ:5}",
      padding_length: 5,
      reset_yearly: true,
      last_value: 0,
    }));

    const { error: seqErr } = await adminClient
      .from("document_sequences")
      .insert(sequenceRows);

    if (seqErr) {
      throw new DomainError(
        `Failed to initialize document sequences: ${seqErr.message}`,
        "SEQUENCE_SEED_FAILED",
        500,
      );
    }

    await adminClient.from("audit_logs").insert({
      company_id: company.id,
      actor_id: authUserId,
      actor_name_snapshot: input.adminFullName,
      actor_role_snapshot: "admin",
      entity_type: "company",
      entity_id: company.id,
      entity_number: input.companyCode.toUpperCase(),
      action: "workspace.initialized",
      new_values: {
        companyName: input.companyName,
        adminEmail: input.adminEmail,
      },
    });

    return { companyId: company.id, userId: authUserId };
  } catch (err) {
    await adminClient.auth.admin.deleteUser(authUserId);
    if (createdCompanyId) {
      await adminClient.from("companies").delete().eq("id", createdCompanyId);
    }
    throw err;
  }
}

export async function updateCompanyProfile(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<CompanyProfile> {
  assertPermission(session, "system.manage_settings");
  const parsed = companyProfileSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid company profile data.",
    );
  }
  const input = parsed.data;

  const { data, error } = await supabase
    .from("companies")
    .update({
      name: input.name,
      legal_name: input.legalName || null,
      npwp: input.npwp || null,
      nib: input.nib || null,
      address: input.address || null,
      city: input.city || null,
      province: input.province || null,
      postal_code: input.postalCode || null,
      phone: input.phone || null,
      email: input.email || null,
      website: input.website || null,
      default_currency: input.defaultCurrency.toUpperCase(),
      signatory_name: input.signatoryName || null,
      signatory_title: input.signatoryTitle || null,
      bank_accounts: input.bankAccounts,
    })
    .eq("id", session.company.id)
    .select("*")
    .single<RawCompanyRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update company profile: ${error?.message ?? "unknown"}`,
      "COMPANY_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapCompanyRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "company",
    entityId: updated.id,
    entityNumber: updated.code,
    action: "company.profile_updated",
    oldValues: {
      name: session.company.name,
      legalName: session.company.legalName,
      npwp: session.company.npwp,
      defaultCurrency: session.company.defaultCurrency,
    },
    newValues: {
      name: updated.name,
      legalName: updated.legalName,
      npwp: updated.npwp,
      defaultCurrency: updated.defaultCurrency,
    },
  });

  return updated;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const MAX_COMPANY_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MiB

export interface UploadCompanyLogoInput {
  fileName: string;
  mimeType: string;
  fileBytes: Uint8Array;
}

const COMPANY_IMAGE_CONFIG = {
  logo: {
    column: "logo_document_id",
    referenceType: "company_logo",
    notes: "Company letterhead logo",
    label: "Logo",
    auditUpdated: "company.logo_updated",
    auditRemoved: "company.logo_removed",
  },
  signature: {
    column: "signature_document_id",
    referenceType: "company_signature",
    notes: "Company digital signature",
    label: "Digital signature",
    auditUpdated: "company.signature_updated",
    auditRemoved: "company.signature_removed",
  },
} as const;

async function uploadCompanyImageAsset(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  kind: "logo" | "signature",
  input: UploadCompanyLogoInput,
): Promise<CompanyProfile> {
  assertPermission(session, "system.manage_settings");
  const cfg = COMPANY_IMAGE_CONFIG[kind];
  if (input.fileBytes.byteLength <= 0) {
    throw new ValidationError(`${cfg.label} file cannot be empty.`);
  }
  if (input.fileBytes.byteLength > MAX_COMPANY_IMAGE_BYTES) {
    throw new ValidationError(
      `${cfg.label} file exceeds maximum size of 5 MiB.`,
    );
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.has(input.mimeType)) {
    throw new ValidationError(
      `Unsupported ${kind} format '${input.mimeType}'. Allowed: PNG, JPG, WEBP.`,
    );
  }

  const doc = await uploadDocumentRecord(supabase, adminStorageClient, session, {
    documentType: "other",
    referenceType: cfg.referenceType,
    referenceId: session.company.id,
    fileName: input.fileName,
    mimeType: input.mimeType,
    fileBytes: input.fileBytes,
    notes: cfg.notes,
  });

  const { data, error } = await supabase
    .from("companies")
    .update({ [cfg.column]: doc.id })
    .eq("id", session.company.id)
    .select("*")
    .single<RawCompanyRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to link company ${kind}: ${error?.message ?? "unknown"}`,
      "COMPANY_IMAGE_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapCompanyRow(data);
  const previousId =
    kind === "logo"
      ? (session.company.logoDocumentId ?? null)
      : (session.company.signatureDocumentId ?? null);
  await recordAuditLog(supabase, session, {
    entityType: "company",
    entityId: updated.id,
    entityNumber: updated.code,
    action: cfg.auditUpdated,
    oldValues: { documentId: previousId },
    newValues: { documentId: doc.id, fileName: doc.fileName },
  });

  return updated;
}

async function removeCompanyImageAsset(
  supabase: SupabaseClient,
  session: UserSessionContext,
  kind: "logo" | "signature",
): Promise<CompanyProfile> {
  assertPermission(session, "system.manage_settings");
  const cfg = COMPANY_IMAGE_CONFIG[kind];

  const { data, error } = await supabase
    .from("companies")
    .update({ [cfg.column]: null })
    .eq("id", session.company.id)
    .select("*")
    .single<RawCompanyRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to remove company ${kind}: ${error?.message ?? "unknown"}`,
      "COMPANY_IMAGE_REMOVE_FAILED",
      500,
    );
  }

  const updated = mapCompanyRow(data);
  const previousId =
    kind === "logo"
      ? (session.company.logoDocumentId ?? null)
      : (session.company.signatureDocumentId ?? null);
  await recordAuditLog(supabase, session, {
    entityType: "company",
    entityId: updated.id,
    entityNumber: updated.code,
    action: cfg.auditRemoved,
    oldValues: { documentId: previousId },
    newValues: { documentId: null },
  });

  return updated;
}

export async function uploadCompanyLogo(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  input: UploadCompanyLogoInput,
): Promise<CompanyProfile> {
  return uploadCompanyImageAsset(
    supabase,
    adminStorageClient,
    session,
    "logo",
    input,
  );
}

export async function removeCompanyLogo(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<CompanyProfile> {
  return removeCompanyImageAsset(supabase, session, "logo");
}

export async function uploadCompanySignature(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  input: UploadCompanyLogoInput,
): Promise<CompanyProfile> {
  return uploadCompanyImageAsset(
    supabase,
    adminStorageClient,
    session,
    "signature",
    input,
  );
}

export async function removeCompanySignature(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<CompanyProfile> {
  return removeCompanyImageAsset(supabase, session, "signature");
}

export async function getCompanySettings(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<CompanySettings> {
  const { data, error } = await supabase
    .from("settings")
    .select("*")
    .eq("company_id", session.company.id)
    .maybeSingle<RawSettingsRow>();

  if (error) {
    throw new DomainError(
      `Failed to load settings: ${error.message}`,
      "SETTINGS_READ_FAILED",
      500,
    );
  }

  if (!data) {
    throw new NotFoundError("Company settings record not found.");
  }

  return mapSettingsRow(data);
}

export async function updateCompanySettings(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<CompanySettings> {
  assertPermission(session, "system.manage_settings");
  const parsed = companySettingsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid settings values.",
    );
  }
  const input = parsed.data;

  const previous = await getCompanySettings(supabase, session);

  if (input.defaultTaxRateId) {
    const { data: taxRow } = await supabase
      .from("tax_rates")
      .select("id, is_active")
      .eq("id", input.defaultTaxRateId)
      .eq("company_id", session.company.id)
      .maybeSingle<{ id: string; is_active: boolean }>();

    if (!taxRow || !taxRow.is_active) {
      throw new ValidationError(
        "Selected default tax rate is invalid or inactive.",
      );
    }
  }

  const uniqueReminderDays = Array.from(
    new Set(input.invoiceDueReminderDays),
  ).sort((a, b) => b - a);

  const { data, error } = await supabase
    .from("settings")
    .update({
      default_tax_rate_id: input.defaultTaxRateId ?? null,
      default_payment_terms_days: input.defaultPaymentTermsDays,
      require_delivery_before_invoice: input.requireDeliveryBeforeInvoice,
      allow_over_delivery_with_override: input.allowOverDeliveryWithOverride,
      allow_over_invoice_with_override: input.allowOverInvoiceWithOverride,
      tax_calculation_mode: input.taxCalculationMode,
      invoice_due_reminder_days: uniqueReminderDays,
      po_unprocessed_reminder_days: input.poUnprocessedReminderDays,
      bast_missing_reminder_days: input.bastMissingReminderDays,
      faktur_pajak_missing_reminder_days: input.fakturPajakMissingReminderDays,
      updated_by: session.user.id,
    })
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawSettingsRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update settings: ${error?.message ?? "unknown"}`,
      "SETTINGS_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapSettingsRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "settings",
    entityId: updated.id,
    action: "settings.updated",
    oldValues: {
      defaultPaymentTermsDays: previous.defaultPaymentTermsDays,
      requireDeliveryBeforeInvoice: previous.requireDeliveryBeforeInvoice,
      allowOverDeliveryWithOverride: previous.allowOverDeliveryWithOverride,
      allowOverInvoiceWithOverride: previous.allowOverInvoiceWithOverride,
      taxCalculationMode: previous.taxCalculationMode,
    },
    newValues: {
      defaultPaymentTermsDays: updated.defaultPaymentTermsDays,
      requireDeliveryBeforeInvoice: updated.requireDeliveryBeforeInvoice,
      allowOverDeliveryWithOverride: updated.allowOverDeliveryWithOverride,
      allowOverInvoiceWithOverride: updated.allowOverInvoiceWithOverride,
      taxCalculationMode: updated.taxCalculationMode,
    },
  });

  return updated;
}

export async function listTaxRates(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<TaxRate[]> {
  const { data, error } = await supabase
    .from("tax_rates")
    .select("*")
    .eq("company_id", session.company.id)
    .order("is_default", { ascending: false })
    .order("code", { ascending: true })
    .returns<RawTaxRateRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load tax rates: ${error.message}`,
      "TAX_READ_FAILED",
      500,
    );
  }

  return (data ?? []).map(mapTaxRateRow);
}

export async function createTaxRate(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<TaxRate> {
  assertPermission(session, "system.manage_settings");
  const parsed = taxRateCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid tax rate input.",
    );
  }
  const input = parsed.data;
  if (input.isDefault && !input.isActive) {
    throw new ValidationError("Default tax rate must remain active.");
  }
  const normalizedRate = roundMoney(input.ratePercent, "ratePercent").toNumber();

  if (input.isDefault && input.isActive) {
    await supabase
      .from("tax_rates")
      .update({ is_default: false })
      .eq("company_id", session.company.id)
      .eq("is_default", true);
  }

  const { data, error } = await supabase
    .from("tax_rates")
    .insert({
      company_id: session.company.id,
      code: input.code.toUpperCase(),
      name: input.name,
      rate_percent: normalizedRate,
      is_default: input.isDefault,
      is_active: input.isActive,
    })
    .select("*")
    .single<RawTaxRateRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to create tax rate: ${error?.message ?? "unknown"}`,
      "TAX_CREATE_FAILED",
      400,
    );
  }

  const created = mapTaxRateRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "tax_rate",
    entityId: created.id,
    entityNumber: created.code,
    action: "tax_rate.created",
    newValues: {
      code: created.code,
      name: created.name,
      ratePercent: created.ratePercent,
      isDefault: created.isDefault,
    },
  });

  return created;
}

export async function updateTaxRate(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<TaxRate> {
  assertPermission(session, "system.manage_settings");
  const parsed = taxRateUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid tax rate update.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: fetchError } = await supabase
    .from("tax_rates")
    .select("*")
    .eq("id", input.id)
    .eq("company_id", session.company.id)
    .maybeSingle<RawTaxRateRow>();

  if (fetchError || !existing) {
    throw new NotFoundError("Tax rate not found.");
  }

  if (existing.is_default && !input.isActive) {
    throw new ValidationError(
      "Cannot deactivate the active default tax rate. Assign another default tax rate first.",
    );
  }

  if (input.isDefault && !input.isActive) {
    throw new ValidationError("Default tax rate must remain active.");
  }

  if (input.isDefault && !existing.is_default) {
    await supabase
      .from("tax_rates")
      .update({ is_default: false })
      .eq("company_id", session.company.id)
      .eq("is_default", true);
  }

  const normalizedRate = roundMoney(input.ratePercent, "ratePercent").toNumber();

  const { data, error } = await supabase
    .from("tax_rates")
    .update({
      name: input.name,
      rate_percent: normalizedRate,
      is_default: input.isDefault,
      is_active: input.isActive,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawTaxRateRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update tax rate: ${error?.message ?? "unknown"}`,
      "TAX_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapTaxRateRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "tax_rate",
    entityId: updated.id,
    entityNumber: updated.code,
    action: "tax_rate.updated",
    oldValues: {
      name: existing.name,
      ratePercent: existing.rate_percent,
      isDefault: existing.is_default,
      isActive: existing.is_active,
    },
    newValues: {
      name: updated.name,
      ratePercent: updated.ratePercent,
      isDefault: updated.isDefault,
      isActive: updated.isActive,
    },
  });

  return updated;
}

export async function listCompanyUsers(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<AuthenticatedUserProfile[]> {
  assertPermission(session, "system.manage_users");

  const { data, error } = await supabase
    .from("users")
    .select(
      "id, company_id, full_name, email, phone, job_title, signature_document_id, role, is_active",
    )
    .eq("company_id", session.company.id)
    .order("is_active", { ascending: false })
    .order("role", { ascending: true })
    .order("full_name", { ascending: true })
    .returns<RawUserRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load company users: ${error.message}`,
      "USER_READ_FAILED",
      500,
    );
  }

  return (data ?? []).map(mapUserRow);
}

export async function createCompanyUser(
  supabase: SupabaseClient,
  adminClient: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<AuthenticatedUserProfile> {
  assertPermission(session, "system.manage_users");
  const parsed = createCompanyUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid user creation input.",
    );
  }
  const input = parsed.data;

  const { data: createdAuth, error: authErr } =
    await adminClient.auth.admin.createUser({
      email: input.email,
      password: input.temporaryPassword,
      email_confirm: true,
      user_metadata: { full_name: input.fullName },
    });

  if (authErr || !createdAuth.user) {
    throw new ValidationError(
      authErr?.message ?? "Failed to create authentication user.",
    );
  }

  const newUserId = createdAuth.user.id;

  const { data, error } = await adminClient
    .from("users")
    .insert({
      id: newUserId,
      company_id: session.company.id,
      full_name: input.fullName,
      email: input.email,
      phone: input.phone || null,
      role: input.role,
      is_active: true,
    })
    .select("id, company_id, full_name, email, phone, role, is_active")
    .single<RawUserRow>();

  if (error || !data) {
    await adminClient.auth.admin.deleteUser(newUserId);
    throw new DomainError(
      `Failed to save company user profile: ${error?.message ?? "unknown"}`,
      "USER_CREATE_FAILED",
      400,
    );
  }

  const created = mapUserRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "user",
    entityId: created.id,
    entityNumber: created.email,
    action: "user.created",
    newValues: {
      fullName: created.fullName,
      email: created.email,
      role: created.role,
    },
  });

  return created;
}

export async function updateCompanyUserRole(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<AuthenticatedUserProfile> {
  assertPermission(session, "system.manage_users");
  const parsed = updateCompanyUserRoleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid role update input.",
    );
  }
  const input = parsed.data;

  const allUsers = await listCompanyUsers(supabase, session);
  const target = allUsers.find((u) => u.id === input.userId);
  if (!target) {
    throw new NotFoundError("Target user not found in this company.");
  }

  assertCompanyRetainsActiveAdmin(
    allUsers,
    target.id,
    input.role,
    target.isActive,
  );

  const { data, error } = await supabase
    .from("users")
    .update({ role: input.role })
    .eq("id", target.id)
    .eq("company_id", session.company.id)
    .select("id, company_id, full_name, email, phone, role, is_active")
    .single<RawUserRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update user role: ${error?.message ?? "unknown"}`,
      "USER_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapUserRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "user",
    entityId: updated.id,
    entityNumber: updated.email,
    action: "user.role_updated",
    oldValues: { role: target.role },
    newValues: { role: updated.role },
    reason: input.reason ?? null,
  });

  return updated;
}

export async function updateCompanyUserName(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<AuthenticatedUserProfile> {
  assertPermission(session, "system.manage_users");
  const parsed = updateCompanyUserNameSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid user name input.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("users")
    .select(
      "id, company_id, full_name, email, phone, job_title, signature_document_id, role, is_active",
    )
    .eq("id", input.userId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawUserRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Target user not found in this company.");
  }

  const nextJobTitle =
    input.jobTitle !== undefined
      ? input.jobTitle?.trim() || null
      : existing.job_title;

  const { data, error } = await supabase
    .from("users")
    .update({ full_name: input.fullName, job_title: nextJobTitle })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select(
      "id, company_id, full_name, email, phone, job_title, signature_document_id, role, is_active",
    )
    .single<RawUserRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update user name: ${error?.message ?? "unknown"}`,
      "USER_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapUserRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "user",
    entityId: updated.id,
    entityNumber: updated.email,
    action: "user.name_updated",
    oldValues: { fullName: existing.full_name, jobTitle: existing.job_title },
    newValues: { fullName: updated.fullName, jobTitle: updated.jobTitle },
  });

  return updated;
}

export async function uploadCompanyUserSignature(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  userId: string,
  input: UploadCompanyLogoInput,
): Promise<AuthenticatedUserProfile> {
  assertPermission(session, "system.manage_users");
  if (input.fileBytes.byteLength <= 0) {
    throw new ValidationError("User signature file cannot be empty.");
  }
  if (input.fileBytes.byteLength > MAX_COMPANY_IMAGE_BYTES) {
    throw new ValidationError("User signature file exceeds maximum size of 5 MiB.");
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.has(input.mimeType)) {
    throw new ValidationError(
      `Unsupported signature format '${input.mimeType}'. Allowed: PNG, JPG, WEBP.`,
    );
  }

  const { data: existing, error: findErr } = await supabase
    .from("users")
    .select(
      "id, company_id, full_name, email, phone, job_title, signature_document_id, role, is_active",
    )
    .eq("id", userId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawUserRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Target user not found in this company.");
  }

  const doc = await uploadDocumentRecord(supabase, adminStorageClient, session, {
    documentType: "other",
    referenceType: "user_signature",
    referenceId: existing.id,
    fileName: input.fileName,
    mimeType: input.mimeType,
    fileBytes: input.fileBytes,
    notes: `Digital signature for user ${existing.full_name}`,
  });

  const { data, error } = await supabase
    .from("users")
    .update({ signature_document_id: doc.id })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select(
      "id, company_id, full_name, email, phone, job_title, signature_document_id, role, is_active",
    )
    .single<RawUserRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to link user signature: ${error?.message ?? "unknown"}`,
      "USER_SIGNATURE_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapUserRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "user",
    entityId: updated.id,
    entityNumber: updated.email,
    action: "user.signature_uploaded",
    oldValues: { signatureDocumentId: existing.signature_document_id },
    newValues: { signatureDocumentId: updated.signatureDocumentId },
  });

  return updated;
}

export async function removeCompanyUserSignature(
  supabase: SupabaseClient,
  session: UserSessionContext,
  userId: string,
): Promise<AuthenticatedUserProfile> {
  assertPermission(session, "system.manage_users");

  const { data: existing, error: findErr } = await supabase
    .from("users")
    .select(
      "id, company_id, full_name, email, phone, job_title, signature_document_id, role, is_active",
    )
    .eq("id", userId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawUserRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Target user not found in this company.");
  }

  const { data, error } = await supabase
    .from("users")
    .update({ signature_document_id: null })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select(
      "id, company_id, full_name, email, phone, job_title, signature_document_id, role, is_active",
    )
    .single<RawUserRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to remove user signature: ${error?.message ?? "unknown"}`,
      "USER_SIGNATURE_REMOVE_FAILED",
      500,
    );
  }

  const updated = mapUserRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "user",
    entityId: updated.id,
    entityNumber: updated.email,
    action: "user.signature_removed",
    oldValues: { signatureDocumentId: existing.signature_document_id },
    newValues: { signatureDocumentId: null },
  });

  return updated;
}

export async function toggleCompanyUserActive(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<AuthenticatedUserProfile> {
  assertPermission(session, "system.manage_users");
  const parsed = toggleCompanyUserActiveSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid status update input.",
    );
  }
  const input = parsed.data;

  if (input.userId === session.user.id && !input.isActive) {
    throw new ValidationError("You cannot deactivate your own active account.");
  }

  const allUsers = await listCompanyUsers(supabase, session);
  const target = allUsers.find((u) => u.id === input.userId);
  if (!target) {
    throw new NotFoundError("Target user not found in this company.");
  }

  assertCompanyRetainsActiveAdmin(
    allUsers,
    target.id,
    target.role,
    input.isActive,
  );

  const { data, error } = await supabase
    .from("users")
    .update({ is_active: input.isActive })
    .eq("id", target.id)
    .eq("company_id", session.company.id)
    .select("id, company_id, full_name, email, phone, role, is_active")
    .single<RawUserRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update user status: ${error?.message ?? "unknown"}`,
      "USER_STATUS_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapUserRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "user",
    entityId: updated.id,
    entityNumber: updated.email,
    action: updated.isActive ? "user.activated" : "user.deactivated",
    oldValues: { isActive: target.isActive },
    newValues: { isActive: updated.isActive },
    reason: input.reason ?? null,
  });

  return updated;
}

export async function deleteCompanyUser(
  supabase: SupabaseClient,
  adminClient: SupabaseClient,
  session: UserSessionContext,
  userId: string,
): Promise<void> {
  assertPermission(session, "system.manage_users");
  if (!userId) {
    throw new ValidationError("User ID is required.");
  }
  if (userId === session.user.id) {
    throw new ValidationError("Tidak dapat menghapus akun Anda sendiri.");
  }

  const allUsers = await listCompanyUsers(supabase, session);
  const target = allUsers.find((u) => u.id === userId);
  if (!target) {
    throw new NotFoundError("Target user not found in this company.");
  }

  assertCompanyRetainsActiveAdmin(allUsers, target.id, target.role, false);

  const { error: deleteErr } = await adminClient
    .from("users")
    .delete()
    .eq("id", target.id)
    .eq("company_id", session.company.id);

  if (deleteErr) {
    if (deleteErr.code === "23503") {
      throw new ValidationError(
        "User tidak dapat dihapus permanen karena sudah memiliki riwayat transaksi atau audit log. Gunakan Deactivate untuk menonaktifkan akun ini.",
      );
    }
    throw new DomainError(
      `Failed to delete user: ${deleteErr.message}`,
      "USER_DELETE_FAILED",
      500,
    );
  }

  const { error: authErr } = await adminClient.auth.admin.deleteUser(target.id);
  if (authErr && !authErr.message.toLowerCase().includes("not found")) {
    throw new DomainError(
      `User removed from company, but failed to delete Auth account: ${authErr.message}`,
      "AUTH_USER_DELETE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "user",
    entityId: target.id,
    entityNumber: target.email,
    action: "user.deleted",
    oldValues: {
      fullName: target.fullName,
      email: target.email,
      role: target.role,
    },
  });
}

export interface RolePermissionMatrixRow {
  role: UserRole;
  permissions: Record<PermissionKey, boolean>;
}

export async function listCompanyRolePermissions(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<RolePermissionMatrixRow[]> {
  assertPermission(session, "system.manage_users");

  const { data, error } = await supabase
    .from("role_permissions")
    .select("id, company_id, role, permission_key, is_allowed")
    .or(`company_id.is.null,company_id.eq.${session.company.id}`)
    .returns<RawPermissionRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load role permissions: ${error.message}`,
      "PERMISSIONS_READ_FAILED",
      500,
    );
  }

  const overrides: RolePermissionOverride[] = (data ?? []).map((row) => ({
    id: row.id,
    companyId: row.company_id,
    role: row.role,
    permissionKey: row.permission_key,
    isAllowed: row.is_allowed,
  }));

  return ALL_USER_ROLES.map((role) => {
    const resolved = resolveEffectivePermissions(role, overrides);
    const permissions = {} as Record<PermissionKey, boolean>;
    for (const key of ALL_PERMISSION_KEYS) {
      permissions[key] = resolved.has(key);
    }
    return { role, permissions };
  });
}

export async function updateCompanyRolePermission(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<void> {
  assertPermission(session, "system.manage_users");
  const parsed = updateRolePermissionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid permission update input.",
    );
  }
  const input = parsed.data;

  if (
    input.role === "admin" &&
    !input.isAllowed &&
    (input.permissionKey === "system.manage_users" ||
      input.permissionKey === "system.manage_settings")
  ) {
    throw new ValidationError(
      "Cannot revoke core administrative permissions from the Admin role.",
    );
  }

  const { error } = await supabase.from("role_permissions").upsert(
    {
      company_id: session.company.id,
      role: input.role,
      permission_key: input.permissionKey,
      is_allowed: input.isAllowed,
    },
    { onConflict: "company_id,role,permission_key" },
  );

  if (error) {
    throw new DomainError(
      `Failed to save role permission override: ${error.message}`,
      "PERMISSION_UPDATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "role_permission",
    entityId: session.company.id,
    entityNumber: `${input.role}:${input.permissionKey}`,
    action: "role_permission.updated",
    newValues: {
      role: input.role,
      permissionKey: input.permissionKey,
      isAllowed: input.isAllowed,
    },
  });
}

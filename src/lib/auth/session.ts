import { redirect } from "next/navigation";
import { cache } from "react";
import {
  assertPermission,
  assertRole,
  resolveEffectivePermissions,
} from "@/lib/auth/permissions";
import { PermissionDeniedError } from "@/lib/errors/domain-errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BankAccountInfo,
  CompanyProfile,
  PermissionKey,
  RolePermissionOverride,
  UserRole,
  UserSessionContext,
} from "@/types/domain";

interface RawUserRow {
  id: string;
  company_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  job_title?: string | null;
  signature_document_id?: string | null;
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

interface RawRolePermissionRow {
  id: string;
  company_id: string | null;
  role: UserRole;
  permission_key: PermissionKey;
  is_allowed: boolean;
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
 * Loads the authenticated user's profile, active company, and resolved RBAC permissions.
 * Memoized per request via React `cache()` and parallelizes company + permission queries.
 * Returns null if unauthenticated or if Supabase environment is not configured yet.
 */
export const getOptionalSession = cache(
  async (): Promise<UserSessionContext | null> => {
    if (!isSupabaseConfigured()) {
      return null;
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { user: authUser },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !authUser) {
      return null;
    }

    const { data: userRow, error: userError } = await supabase
      .from("users")
      .select(
        "id, company_id, full_name, email, phone, role, job_title, signature_document_id, is_active",
      )
      .eq("id", authUser.id)
      .maybeSingle<RawUserRow>();

    if (userError || !userRow || !userRow.is_active) {
      return null;
    }

    const [companyRes, permissionRes] = await Promise.all([
      supabase
        .from("companies")
        .select(
          "id, code, name, legal_name, npwp, nib, address, city, province, postal_code, phone, email, website, default_currency, bank_accounts, logo_document_id, signature_document_id, signatory_name, signatory_title, is_active",
        )
        .eq("id", userRow.company_id)
        .maybeSingle<RawCompanyRow>(),
      supabase
        .from("role_permissions")
        .select("id, company_id, role, permission_key, is_allowed")
        .eq("role", userRow.role)
        .returns<RawRolePermissionRow[]>(),
    ]);

    const { data: companyRow, error: companyError } = companyRes;
    if (companyError || !companyRow || !companyRow.is_active) {
      return null;
    }

    const overrides: RolePermissionOverride[] = (
      permissionRes.data ?? []
    ).map((row) => ({
      id: row.id,
      companyId: row.company_id,
      role: row.role,
      permissionKey: row.permission_key,
      isAllowed: row.is_allowed,
    }));

    const permissions = resolveEffectivePermissions(userRow.role, overrides);

    return {
      user: {
        id: userRow.id,
        companyId: userRow.company_id,
        fullName: userRow.full_name,
        email: userRow.email,
        phone: userRow.phone,
        role: userRow.role,
        jobTitle: userRow.job_title ?? null,
        signatureDocumentId: userRow.signature_document_id ?? null,
        isActive: userRow.is_active,
      },
      company: mapCompanyRow(companyRow),
      permissions,
    };
  },
);

/**
 * Requires an active authenticated session for Server Actions and API routes.
 */
export async function requireAuth(): Promise<UserSessionContext> {
  const session = await getOptionalSession();
  if (!session) {
    throw new PermissionDeniedError(
      "Authentication required. Please sign in to continue.",
    );
  }
  return session;
}

/**
 * Requires authentication plus a specific RBAC permission key.
 */
export async function requirePermission(
  permissionKey: PermissionKey,
): Promise<UserSessionContext> {
  const session = await requireAuth();
  assertPermission(session, permissionKey);
  return session;
}

/**
 * Requires authentication plus membership in one of the specified roles.
 */
export async function requireRole(
  allowedRoles: readonly UserRole[],
): Promise<UserSessionContext> {
  const session = await requireAuth();
  assertRole(session, allowedRoles);
  return session;
}

/**
 * Server Component page guard that redirects unauthenticated users to /login.
 */
export async function requirePageSession(): Promise<UserSessionContext> {
  const session = await getOptionalSession();
  if (!session) {
    redirect("/login");
  }
  return session;
}

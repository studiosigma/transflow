import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import { listAuditLogs } from "@/services/audit.service";
import {
  assertCompanyRetainsActiveAdmin,
  createTaxRate,
  updateCompanyRolePermission,
  updateTaxRate,
} from "@/services/settings.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: COMPANY_ID,
      fullName: "Actor",
      email: "actor@transflow.local",
      phone: null,
      role,
      isActive: true,
    },
    company: {
      id: COMPANY_ID,
      code: "TF",
      name: "PT Transflow",
      legalName: "PT Transflow",
      npwp: null,
      nib: null,
      address: null,
      city: null,
      province: null,
      postalCode: null,
      phone: null,
      email: null,
      website: null,
      defaultCurrency: "IDR",
      bankAccounts: [],
      isActive: true,
    },
    permissions: resolveEffectivePermissions(role),
  };
}

describe("Company Settings, RBAC Guards & Audit Service", () => {
  it("prevents demoting or deactivating the last active Administrator", () => {
    const users = [
      { id: "admin-1", role: "admin" as const, isActive: true },
      { id: "sales-1", role: "sales" as const, isActive: true },
    ];

    expect(() =>
      assertCompanyRetainsActiveAdmin(users, "admin-1", "finance", true),
    ).toThrowError(ValidationError);

    expect(() =>
      assertCompanyRetainsActiveAdmin(users, "admin-1", "admin", false),
    ).toThrowError(ValidationError);

    const twoAdmins = [
      ...users,
      { id: "admin-2", role: "admin" as const, isActive: true },
    ];
    expect(() =>
      assertCompanyRetainsActiveAdmin(twoAdmins, "admin-1", "finance", true),
    ).not.toThrow();
  });

  it("blocks revoking core admin permissions from Admin role", async () => {
    const fakeClient = {} as unknown as SupabaseClient;

    await expect(
      updateCompanyRolePermission(fakeClient, makeSession("admin"), {
        role: "admin",
        permissionKey: "system.manage_users",
        isAllowed: false,
      }),
    ).rejects.toThrowError(ValidationError);

    await expect(
      updateCompanyRolePermission(fakeClient, makeSession("admin"), {
        role: "admin",
        permissionKey: "system.manage_settings",
        isAllowed: false,
      }),
    ).rejects.toThrowError(ValidationError);
  });

  it("prevents creating an inactive default tax rate or deactivating the active default tax rate", async () => {
    const fakeClient = {} as unknown as SupabaseClient;

    await expect(
      createTaxRate(fakeClient, makeSession("admin"), {
        code: "PPN12",
        name: "PPN 12%",
        ratePercent: 12,
        isDefault: true,
        isActive: false,
      }),
    ).rejects.toThrowError(ValidationError);

    const mockSupabase = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "22222222-2222-4222-8222-222222222211",
                  company_id: COMPANY_ID,
                  code: "PPN11",
                  name: "PPN 11%",
                  rate_percent: 11,
                  is_default: true,
                  is_active: true,
                },
                error: null,
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    await expect(
      updateTaxRate(mockSupabase, makeSession("admin"), {
        id: "22222222-2222-4222-8222-222222222211",
        name: "PPN 11%",
        ratePercent: 11,
        isDefault: true,
        isActive: false,
      }),
    ).rejects.toThrowError(ValidationError);
  });

  it("restricts audit log queries to Admin and Finance roles", async () => {
    const fakeClient = {} as unknown as SupabaseClient;

    await expect(
      listAuditLogs(fakeClient, makeSession("warehouse")),
    ).rejects.toThrowError(PermissionDeniedError);

    await expect(
      listAuditLogs(fakeClient, makeSession("sales")),
    ).rejects.toThrowError(PermissionDeniedError);

    const mockFinanceClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: () => ({
                returns: async () => ({
                  data: [
                    {
                      id: "log-1",
                      company_id: COMPANY_ID,
                      actor_id: "user-1",
                      actor_name_snapshot: "Actor",
                      actor_role_snapshot: "finance",
                      entity_type: "invoice",
                      entity_id: "inv-1",
                      entity_number: "INV-2026-00001",
                      purchase_order_id: null,
                      action: "invoice.issued",
                      old_values: null,
                      new_values: { grandTotal: "100000000.00" },
                      reason: null,
                      metadata: {},
                      created_at: "2026-11-29T00:00:00Z",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    const logs = await listAuditLogs(mockFinanceClient, makeSession("finance"));
    expect(logs).toHaveLength(1);
    expect(logs[0]?.entityNumber).toBe("INV-2026-00001");
  });
});

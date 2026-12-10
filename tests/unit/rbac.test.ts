import { describe, expect, it } from "vitest";
import {
  assertPermission,
  assertRole,
  canViewPricing,
  getNavigationAccess,
  hasPermission,
  resolveEffectivePermissions,
} from "@/lib/auth/permissions";
import { PermissionDeniedError } from "@/lib/errors/domain-errors";
import type { UserRole, UserSessionContext } from "@/types/domain";

function makeSession(
  role: UserRole,
  options: { isActive?: boolean; overrides?: Parameters<typeof resolveEffectivePermissions>[1] } = {},
): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: "company-1",
      fullName: "Test User",
      email: "test@transflow.local",
      phone: null,
      role,
      isActive: options.isActive ?? true,
    },
    company: {
      id: "company-1",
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
    permissions: resolveEffectivePermissions(role, options.overrides),
  };
}

describe("RBAC Permission Matrix & Warehouse Isolation", () => {
  it("grants Admin full operational and system administration permissions", () => {
    const admin = makeSession("admin");
    expect(hasPermission(admin, "system.manage_settings")).toBe(true);
    expect(hasPermission(admin, "system.manage_users")).toBe(true);
    expect(hasPermission(admin, "product.manage_prices")).toBe(true);
    expect(hasPermission(admin, "delivery.override_qty")).toBe(true);
    expect(hasPermission(admin, "invoice.override_qty")).toBe(true);
    expect(hasPermission(admin, "document.cancel_final")).toBe(true);
    expect(canViewPricing("admin")).toBe(true);
  });

  it("scopes Sales permissions properly and denies finance/system admin actions", () => {
    const sales = makeSession("sales");
    expect(hasPermission(sales, "customer.manage")).toBe(true);
    expect(hasPermission(sales, "quotation.manage")).toBe(true);
    expect(hasPermission(sales, "po.manage")).toBe(true);
    expect(hasPermission(sales, "invoice.manage")).toBe(true);
    expect(hasPermission(sales, "payment.view")).toBe(true);

    expect(hasPermission(sales, "payment.manage")).toBe(false);
    expect(hasPermission(sales, "tax_invoice.manage")).toBe(false);
    expect(hasPermission(sales, "product.manage_prices")).toBe(false);
    expect(hasPermission(sales, "system.manage_settings")).toBe(false);
    expect(() => assertPermission(sales, "payment.manage")).toThrowError(
      PermissionDeniedError,
    );
  });

  it("scopes Finance permissions to billing, tax, adjustments, payments, and reports", () => {
    const finance = makeSession("finance");
    expect(hasPermission(finance, "invoice.manage")).toBe(true);
    expect(hasPermission(finance, "invoice.override_qty")).toBe(true);
    expect(hasPermission(finance, "tax_invoice.manage")).toBe(true);
    expect(hasPermission(finance, "adjustment_note.manage")).toBe(true);
    expect(hasPermission(finance, "payment.manage")).toBe(true);
    expect(hasPermission(finance, "receipt.manage")).toBe(true);
    expect(hasPermission(finance, "report.view_financial")).toBe(true);

    expect(hasPermission(finance, "quotation.manage")).toBe(false);
    expect(hasPermission(finance, "delivery.manage")).toBe(false);
    expect(hasPermission(finance, "system.manage_users")).toBe(false);
  });

  it("enforces strict Warehouse price, billing, and navigation isolation", () => {
    const warehouse = makeSession("warehouse");
    expect(canViewPricing("warehouse")).toBe(false);
    expect(hasPermission(warehouse, "so.view_and_process")).toBe(true);
    expect(hasPermission(warehouse, "delivery.manage")).toBe(true);
    expect(hasPermission(warehouse, "bast.manage")).toBe(true);
    expect(hasPermission(warehouse, "delivery_receipt.manage")).toBe(true);

    expect(hasPermission(warehouse, "invoice.manage")).toBe(false);
    expect(hasPermission(warehouse, "payment.view")).toBe(false);
    expect(hasPermission(warehouse, "report.view_financial")).toBe(false);

    const nav = getNavigationAccess("warehouse");
    expect(nav.salesOrders).toBe(true);
    expect(nav.deliveries).toBe(true);
    expect(nav.quotations).toBe(false);
    expect(nav.invoices).toBe(false);
    expect(nav.payments).toBe(false);
    expect(nav.reports).toBe(false);
    expect(nav.settings).toBe(false);
  });

  it("applies company-specific permission overrides over system defaults and rejects inactive users", () => {
    const salesWithOverride = makeSession("sales", {
      overrides: [
        {
          companyId: null,
          role: "sales",
          permissionKey: "report.view_financial",
          isAllowed: false,
        },
        {
          companyId: "company-1",
          role: "sales",
          permissionKey: "report.view_financial",
          isAllowed: true,
        },
      ],
    });
    expect(hasPermission(salesWithOverride, "report.view_financial")).toBe(
      true,
    );

    const inactiveAdmin = makeSession("admin", { isActive: false });
    expect(hasPermission(inactiveAdmin, "system.manage_settings")).toBe(false);
    expect(() => assertRole(inactiveAdmin, ["admin"])).toThrowError(
      PermissionDeniedError,
    );
  });

  it("reflects company RBAC overrides in navigation access and pricing visibility", () => {
    const warehouseWithGrants = makeSession("warehouse", {
      overrides: [
        {
          companyId: "company-1",
          role: "warehouse",
          permissionKey: "quotation.manage",
          isAllowed: true,
        },
        {
          companyId: "company-1",
          role: "warehouse",
          permissionKey: "invoice.manage",
          isAllowed: true,
        },
        {
          companyId: "company-1",
          role: "warehouse",
          permissionKey: "report.view_financial",
          isAllowed: true,
        },
      ],
    });

    expect(canViewPricing(warehouseWithGrants)).toBe(true);
    const nav = getNavigationAccess(warehouseWithGrants);
    expect(nav.quotations).toBe(true);
    expect(nav.invoices).toBe(true);
    expect(nav.reports).toBe(true);
    expect(nav.transactions).toBe(true);
    expect(nav.customers).toBe(false);
  });
});

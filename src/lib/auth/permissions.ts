import { PermissionDeniedError } from "@/lib/errors/domain-errors";
import type {
  PermissionKey,
  RolePermissionOverride,
  UserRole,
  UserSessionContext,
} from "@/types/domain";

export const ALL_USER_ROLES: readonly UserRole[] = [
  "admin",
  "sales",
  "finance",
  "warehouse",
];

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = [
  "system.manage_settings",
  "system.manage_users",
  "product.manage_prices",
  "delivery.override_qty",
  "invoice.override_qty",
  "invoice.override_price",
  "document.cancel_final",
  "customer.manage",
  "quotation.manage",
  "po.manage",
  "so.manage",
  "so.view_and_process",
  "delivery.manage",
  "bast.manage",
  "delivery_receipt.manage",
  "invoice.manage",
  "tax_invoice.manage",
  "adjustment_note.manage",
  "payment.view",
  "payment.manage",
  "receipt.manage",
  "report.view_financial",
];

export const PERMISSION_DESCRIPTIONS: Record<PermissionKey, string> = {
  "system.manage_settings":
    "Configure company profile, tax rates, numbering formats, and policy flags",
  "system.manage_users":
    "Invite/create users, assign roles, and update company RBAC overrides",
  "product.manage_prices":
    "Create/edit master products and record price history updates",
  "delivery.override_qty":
    "Authorize Surat Jalan shipments exceeding remaining PO quantity",
  "invoice.override_qty":
    "Authorize invoicing before delivery or above available quantity",
  "invoice.override_price":
    "Authorize invoice unit price deviation from Customer PO snapshot",
  "document.cancel_final":
    "Cancel finalized documents and issue replacement transactions",
  "customer.manage": "Create, update, and archive customers & PIC contacts",
  "quotation.manage": "Create, send, approve, and manage quotations",
  "po.manage": "Record, verify, and manage Customer POs",
  "so.manage": "Create and confirm Sales Orders and Purchase Requests",
  "so.view_and_process":
    "View Sales Order items/quantities for warehouse fulfillment",
  "delivery.manage": "Create and dispatch Surat Jalan deliveries",
  "bast.manage": "Issue and record signed BAST handover documents",
  "delivery_receipt.manage":
    "Create and confirm Delivery Receipts / Tanda Terima",
  "invoice.manage": "Create and issue Proforma Invoices & Invoices",
  "tax_invoice.manage": "Upload and manage Faktur Pajak records",
  "adjustment_note.manage": "Issue and apply Credit Notes & Debit Notes",
  "payment.view": "View Invoice payment statuses and settlement history",
  "payment.manage": "Record, confirm, and reverse Invoice payments",
  "receipt.manage": "Issue official Kwitansi receipts for confirmed payments",
  "report.view_financial":
    "View executive KPIs, margins, aging, and financial reports",
};

export const DEFAULT_ROLE_PERMISSIONS: Record<
  UserRole,
  readonly PermissionKey[]
> = {
  admin: ALL_PERMISSION_KEYS,
  sales: [
    "customer.manage",
    "quotation.manage",
    "po.manage",
    "so.manage",
    "so.view_and_process",
    "delivery.manage",
    "bast.manage",
    "delivery_receipt.manage",
    "invoice.manage",
    "payment.view",
  ],
  finance: [
    "invoice.manage",
    "invoice.override_qty",
    "invoice.override_price",
    "tax_invoice.manage",
    "adjustment_note.manage",
    "payment.view",
    "payment.manage",
    "receipt.manage",
    "delivery_receipt.manage",
    "report.view_financial",
  ],
  warehouse: [
    "so.view_and_process",
    "delivery.manage",
    "bast.manage",
    "delivery_receipt.manage",
  ],
};

/**
 * Resolves effective permissions by merging baseline defaults with DB system & company overrides.
 * Company-specific rows take precedence over system default rows (`companyId === null`).
 */
export function resolveEffectivePermissions(
  role: UserRole,
  overrides: readonly RolePermissionOverride[] = [],
): Set<PermissionKey> {
  const effective = new Set<PermissionKey>(DEFAULT_ROLE_PERMISSIONS[role]);

  const systemRows = overrides.filter(
    (row) => row.role === role && row.companyId === null,
  );
  for (const row of systemRows) {
    if (row.isAllowed) {
      effective.add(row.permissionKey);
    } else {
      effective.delete(row.permissionKey);
    }
  }

  const companyRows = overrides.filter(
    (row) => row.role === role && row.companyId !== null,
  );
  for (const row of companyRows) {
    if (row.isAllowed) {
      effective.add(row.permissionKey);
    } else {
      effective.delete(row.permissionKey);
    }
  }

  return effective;
}

export function hasPermission(
  session: Pick<UserSessionContext, "user" | "permissions">,
  permissionKey: PermissionKey,
): boolean {
  if (!session.user.isActive) return false;
  return session.permissions.has(permissionKey);
}

/**
 * Business Rule 1.4: Warehouse role must never see prices, discounts, tax, or margins.
 */
export function canViewPricing(role: UserRole): boolean {
  return role !== "warehouse";
}

export function assertRole(
  session: UserSessionContext,
  allowedRoles: readonly UserRole[],
): void {
  if (!session.user.isActive) {
    throw new PermissionDeniedError("User account is inactive.");
  }
  if (!allowedRoles.includes(session.user.role)) {
    throw new PermissionDeniedError(
      `Role '${session.user.role}' is not authorized to access this resource.`,
      { requiredRoles: allowedRoles, actualRole: session.user.role },
    );
  }
}

export function assertPermission(
  session: UserSessionContext,
  permissionKey: PermissionKey,
): void {
  if (!hasPermission(session, permissionKey)) {
    throw new PermissionDeniedError(
      `Missing required permission '${permissionKey}' for role '${session.user.role}'.`,
      { permissionKey, role: session.user.role },
    );
  }
}

export interface NavModuleAccess {
  dashboard: boolean;
  transactions: boolean;
  customers: boolean;
  products: boolean;
  quotations: boolean;
  purchaseOrders: boolean;
  salesOrders: boolean;
  deliveries: boolean;
  invoices: boolean;
  payments: boolean;
  documents: boolean;
  ocrImport: boolean;
  reports: boolean;
  auditLogs: boolean;
  settings: boolean;
}

export function getNavigationAccess(role: UserRole): NavModuleAccess {
  switch (role) {
    case "admin":
      return {
        dashboard: true,
        transactions: true,
        customers: true,
        products: true,
        quotations: true,
        purchaseOrders: true,
        salesOrders: true,
        deliveries: true,
        invoices: true,
        payments: true,
        documents: true,
        ocrImport: true,
        reports: true,
        auditLogs: true,
        settings: true,
      };
    case "sales":
      return {
        dashboard: true,
        transactions: true,
        customers: true,
        products: true,
        quotations: true,
        purchaseOrders: true,
        salesOrders: true,
        deliveries: true,
        invoices: true,
        payments: true, // View Payment per Section 34
        documents: true,
        ocrImport: true,
        reports: false,
        auditLogs: false,
        settings: false,
      };
    case "finance":
      return {
        dashboard: true,
        transactions: true,
        customers: true,
        products: true,
        quotations: false,
        purchaseOrders: true,
        salesOrders: false,
        deliveries: true, // Read BAST/SJ for invoice verification
        invoices: true,
        payments: true,
        documents: true,
        ocrImport: true,
        reports: true,
        auditLogs: true,
        settings: false,
      };
    case "warehouse":
      return {
        dashboard: true,
        transactions: false, // Financial PO workspace hidden; uses SO & Deliveries
        customers: false,
        products: true, // Catalog items only (prices stripped in DTO/RLS)
        quotations: false,
        purchaseOrders: false,
        salesOrders: true,
        deliveries: true,
        invoices: false,
        payments: false,
        documents: true,
        ocrImport: false,
        reports: false,
        auditLogs: false,
        settings: false,
      };
  }
}

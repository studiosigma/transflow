"use client";

import {
  Building2,
  ClipboardCheck,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  ScanText,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { signOutAction } from "@/actions/auth.actions";
import { GlobalSearchModal } from "@/components/layout/global-search-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getNavigationAccess } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import type { UserRole, UserSessionContext } from "@/types/domain";

interface NavItem {
  key: keyof ReturnType<typeof getNavigationAccess>;
  label: string;
  href:
    | "/dashboard"
    | "/transactions"
    | "/customers"
    | "/products"
    | "/quotations"
    | "/purchase-orders"
    | "/sales-orders"
    | "/deliveries"
    | "/invoices"
    | "/payments"
    | "/documents"
    | "/ocr-import"
    | "/reports"
    | "/audit-logs"
    | "/settings";
  activePrefixes?: string[];
  icon: React.ComponentType<{ className?: string }>;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      { key: "dashboard", label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      {
        key: "transactions",
        label: "Transactions",
        href: "/transactions",
        activePrefixes: ["/transactions"],
        icon: ClipboardCheck,
      },
    ],
  },
  {
    title: "Sales & Fulfillment",
    items: [
      { key: "customers", label: "Customers", href: "/customers", icon: Users },
      { key: "products", label: "Products", href: "/products", icon: Package },
      { key: "quotations", label: "Quotations", href: "/quotations", icon: FileText },
      { key: "purchaseOrders", label: "Customer POs", href: "/purchase-orders", icon: ShoppingCart },
      { key: "salesOrders", label: "Sales Orders & PR", href: "/sales-orders", icon: FileSpreadsheet },
      {
        key: "deliveries",
        label: "Deliveries & BAST",
        href: "/deliveries",
        activePrefixes: ["/deliveries", "/bast"],
        icon: Truck,
      },
    ],
  },
  {
    title: "Billing & Finance",
    items: [
      {
        key: "invoices",
        label: "Invoices & Tax",
        href: "/invoices",
        activePrefixes: ["/invoices", "/proforma-invoices", "/tax-invoices"],
        icon: Receipt,
      },
      {
        key: "payments",
        label: "Payments & Receipts",
        href: "/payments",
        activePrefixes: ["/payments", "/receipts"],
        icon: Wallet,
      },
      {
        key: "reports",
        label: "Reports",
        href: "/reports",
        activePrefixes: ["/reports"],
        icon: FileCheck2,
      },
    ],
  },
  {
    title: "Workspace",
    items: [
      {
        key: "documents",
        label: "Documents",
        href: "/documents",
        activePrefixes: ["/documents"],
        icon: FolderArchive,
      },
      {
        key: "ocrImport",
        label: "OCR Import",
        href: "/ocr-import",
        activePrefixes: ["/ocr-import"],
        icon: ScanText,
      },
      {
        key: "auditLogs",
        label: "Audit Logs",
        href: "/audit-logs",
        activePrefixes: ["/audit-logs"],
        icon: History,
      },
      { key: "settings", label: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

function roleBadgeVariant(role: UserRole) {
  switch (role) {
    case "admin":
      return "default" as const;
    case "finance":
      return "info" as const;
    case "sales":
      return "success" as const;
    case "warehouse":
      return "warning" as const;
  }
}

function SidebarNav({
  session,
  pathname,
  onNavigate,
}: {
  session: UserSessionContext;
  pathname: string;
  onNavigate?: () => void;
}) {
  const access = getNavigationAccess(session.user.role);

  return (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div className="border-b border-slate-200 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Building2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                Transflow
              </p>
              <p className="truncate text-xs text-slate-500">
                {session.company.name}
              </p>
            </div>
          </div>
        </div>

        <nav className="space-y-4 p-3">
          {NAV_SECTIONS.map((section) => {
            const visibleItems = section.items.filter((item) => access[item.key]);
            if (visibleItems.length === 0) return null;

            return (
              <div key={section.title} className="space-y-1">
                <p className="px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {section.title}
                </p>
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const prefixes = item.activePrefixes ?? [item.href];
                  const active = prefixes.some(
                    (p) => pathname === p || pathname.startsWith(`${p}/`),
                  );
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      onClick={onNavigate}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                        active
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-200 p-3">
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-medium text-slate-900">
              {session.user.fullName}
            </p>
            <Badge variant={roleBadgeVariant(session.user.role)}>
              {session.user.role.toUpperCase()}
            </Badge>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500">
            {session.user.email}
          </p>
        </div>
        <form action={signOutAction} className="mt-2">
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="w-full justify-start text-slate-600"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}

export function AppShell({
  session,
  children,
}: {
  session: UserSessionContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-slate-50 print:bg-white">
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:block print:hidden">
        <div className="sticky top-0 h-screen overflow-y-auto">
          <SidebarNav session={session} pathname={pathname} />
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 overflow-y-auto border-r border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded-md p-1 text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
            <SidebarNav
              session={session}
              pathname={pathname}
              onNavigate={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs lg:px-6 print:hidden">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <GlobalSearchModal />
          </div>

          <span className="hidden text-xs font-medium text-slate-500 sm:inline-block">
            {session.company.code} &middot; {session.company.defaultCurrency}
          </span>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 lg:p-6 print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}

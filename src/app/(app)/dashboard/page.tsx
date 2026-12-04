import {
  ArrowRight,
  ClipboardCheck,
  FileText,
  FolderArchive,
  Receipt,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  canViewPricing,
  getNavigationAccess,
  hasPermission,
} from "@/lib/auth/permissions";
import { formatCurrency } from "@/lib/decimal/money";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getDashboardKpis } from "@/services/reports.service";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();
  const kpis = await getDashboardKpis(supabase, session);

  const canManageSettings = hasPermission(session, "system.manage_settings");
  const canViewReports =
    session.user.role === "admin" || session.user.role === "finance";
  const pricingVisible = canViewPricing(session.user.role);
  const navAccess = getNavigationAccess(session.user.role);

  const shortcuts = [
    {
      show: navAccess.transactions,
      href: "/transactions",
      title: "Transactions",
      subtitle: "Track orders from PO to payment",
      icon: ClipboardCheck,
    },
    {
      show: navAccess.quotations,
      href: "/quotations",
      title: "Quotations",
      subtitle: "Create and send price quotes",
      icon: FileText,
    },
    {
      show: navAccess.purchaseOrders,
      href: "/purchase-orders",
      title: "Customer POs",
      subtitle: "Manage incoming purchase orders",
      icon: ShoppingCart,
    },
    {
      show: navAccess.deliveries,
      href: "/deliveries",
      title: "Deliveries & BAST",
      subtitle: "Surat Jalan dispatch and handover",
      icon: Truck,
    },
    {
      show: navAccess.invoices,
      href: "/invoices",
      title: "Invoices & Tax",
      subtitle: "Billing, proforma, and Faktur Pajak",
      icon: Receipt,
    },
    {
      show: navAccess.payments,
      href: "/payments",
      title: "Payments & Receipts",
      subtitle: "Record payments and issue Kwitansi",
      icon: Wallet,
    },
    {
      show: navAccess.customers,
      href: "/customers",
      title: "Customers",
      subtitle: "Customer directory and contacts",
      icon: Users,
    },
    {
      show: navAccess.documents,
      href: "/documents",
      title: "Document Center",
      subtitle: "Browse and preview uploaded files",
      icon: FolderArchive,
    },
  ].filter((item) => item.show);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Welcome back, {session.user.fullName}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {session.company.name} &middot; {session.user.role.toUpperCase()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pricingVisible ? (
            <Link href={"/transactions" as "/dashboard"}>
              <Button variant="outline" size="sm">
                Transactions
              </Button>
            </Link>
          ) : null}
          {canViewReports ? (
            <Link href={"/reports" as "/dashboard"}>
              <Button variant="outline" size="sm">
                Reports
              </Button>
            </Link>
          ) : null}
          {canManageSettings ? (
            <Link href="/settings">
              <Button variant="outline" size="sm">
                <Settings className="h-3.5 w-3.5" />
                Settings
              </Button>
            </Link>
          ) : null}
        </div>
      </div>

      {kpis.financial ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <p className="text-xs text-slate-500">
              Active PO Value ({kpis.financial.activePoCount})
            </p>
            <p className="mt-1 text-lg font-semibold text-slate-900">
              {formatCurrency(
                kpis.financial.totalPoValue,
                session.company.defaultCurrency,
              )}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {kpis.financial.openQuotationsCount} open quotations
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs text-slate-500">Invoiced Revenue</p>
            <p className="mt-1 text-lg font-semibold text-slate-900">
              {formatCurrency(
                kpis.financial.totalInvoiced,
                session.company.defaultCurrency,
              )}
            </p>
            <p className="mt-1 text-[11px] text-emerald-700">
              Collected:{" "}
              {formatCurrency(
                kpis.financial.totalCollected,
                session.company.defaultCurrency,
              )}
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs text-slate-500">Outstanding AR</p>
            <p className="mt-1 text-lg font-semibold text-amber-700">
              {formatCurrency(
                kpis.financial.totalOutstandingAr,
                session.company.defaultCurrency,
              )}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {kpis.financial.overdueInvoicesCount} overdue invoices
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs text-slate-500">Overdue Amount</p>
            <p className="mt-1 text-lg font-semibold text-rose-700">
              {formatCurrency(
                kpis.financial.overdueArAmount,
                session.company.defaultCurrency,
              )}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Past invoice due date
            </p>
          </Card>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Active Sales Orders</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">
            {kpis.operational.activeSalesOrders}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Open Purchase Requests</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">
            {kpis.operational.openPurchaseRequests}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Deliveries in Transit</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">
            {kpis.operational.deliveriesInTransit}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Pending BAST</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">
            {kpis.operational.pendingBast}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Delivered Units</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">
            {kpis.operational.deliveredUnitsTotal}
          </p>
        </Card>
      </div>

      <div className="space-y-3">
        <h2 className="text-xs font-medium uppercase tracking-wider text-slate-400">
          Quick Access
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {shortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href as "/dashboard"}
                className="group rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300"
              >
                <div className="flex items-center justify-between">
                  <Icon className="h-4 w-4 text-slate-500 group-hover:text-slate-900" />
                  <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
                </div>
                <p className="mt-3 text-sm font-medium text-slate-900">
                  {item.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{item.subtitle}</p>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

import {
  Building2,
  CheckCircle2,
  KeyRound,
  Settings,
  Shield,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  canViewPricing,
  hasPermission,
  PERMISSION_DESCRIPTIONS,
} from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { formatCurrency } from "@/lib/decimal/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listDocumentSequences } from "@/services/numbering.service";
import { getDashboardKpis } from "@/services/reports.service";
import { getCompanySettings, listTaxRates } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();

  const [settings, taxRates, sequences, kpis] = await Promise.all([
    getCompanySettings(supabase, session),
    listTaxRates(supabase, session),
    listDocumentSequences(supabase, session),
    getDashboardKpis(supabase, session),
  ]);

  const defaultTax = taxRates.find((t) => t.id === settings.defaultTaxRateId);
  const canManageSettings = hasPermission(session, "system.manage_settings");
  const canViewReports =
    session.user.role === "admin" || session.user.role === "finance";
  const pricingVisible = canViewPricing(session.user.role);
  const permissionList = Array.from(session.permissions);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Dashboard
            </h1>
            <Badge variant="info">Live KPIs</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Signed in as <span className="font-medium text-slate-800">{session.user.fullName}</span>{" "}
            ({session.user.role.toUpperCase()}) at {session.company.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pricingVisible ? (
            <Link href={"/transactions" as "/dashboard"}>
              <Button variant="outline">Transaction Workspace</Button>
            </Link>
          ) : null}
          {canViewReports ? (
            <Link href={"/reports" as "/dashboard"}>
              <Button variant="outline">Financial Reports</Button>
            </Link>
          ) : null}
          {canManageSettings ? (
            <Link href="/settings">
              <Button variant="outline">
                <Settings className="h-4 w-4" />
                Manage Settings
              </Button>
            </Link>
          ) : null}
        </div>
      </div>

      {kpis.financial ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Total PO Value ({kpis.financial.activePoCount} active)
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900">
              {formatCurrency(kpis.financial.totalPoValue, session.company.defaultCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Open Quotations: {kpis.financial.openQuotationsCount}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Invoiced Revenue
            </p>
            <p className="mt-1 text-lg font-bold text-blue-700">
              {formatCurrency(kpis.financial.totalInvoiced, session.company.defaultCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Collected: {formatCurrency(kpis.financial.totalCollected, session.company.defaultCurrency)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Outstanding AR
            </p>
            <p className="mt-1 text-lg font-bold text-amber-700">
              {formatCurrency(kpis.financial.totalOutstandingAr, session.company.defaultCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Overdue: {kpis.financial.overdueInvoicesCount} invoices
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Overdue AR Amount
            </p>
            <p className="mt-1 text-lg font-bold text-rose-700">
              {formatCurrency(kpis.financial.overdueArAmount, session.company.defaultCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Past invoice due date
            </p>
          </Card>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Active Sales Orders
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {kpis.operational.activeSalesOrders}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Open Purchase Requests
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {kpis.operational.openPurchaseRequests}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Deliveries In Transit
          </p>
          <p className="mt-1 text-xl font-bold text-blue-700">
            {kpis.operational.deliveriesInTransit}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Pending BAST
          </p>
          <p className="mt-1 text-xl font-bold text-amber-700">
            {kpis.operational.pendingBast}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium uppercase text-slate-500">
            Delivered Units
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-700">
            {kpis.operational.deliveredUnitsTotal}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Building2 className="h-4 w-4 text-blue-600" />
              Company Entity
            </CardTitle>
            <CardDescription>{session.company.legalName ?? session.company.name}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">Code:</span>{" "}
              {session.company.code}
            </p>
            <p>
              <span className="font-medium text-slate-800">NPWP:</span>{" "}
              {session.company.npwp ?? "Not configured"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Currency:</span>{" "}
              {session.company.defaultCurrency}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Shield className="h-4 w-4 text-blue-600" />
              Transaction Governance
            </CardTitle>
            <CardDescription>Active company policies</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">Default Tax:</span>{" "}
              {defaultTax ? `${defaultTax.name} (${defaultTax.ratePercent}%)` : "None"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Tax Mode:</span>{" "}
              <code>{settings.taxCalculationMode}</code>
            </p>
            <p>
              <span className="font-medium text-slate-800">Delivery Gate:</span>{" "}
              {settings.requireDeliveryBeforeInvoice
                ? "Strict delivery before invoice"
                : "Pre-delivery invoice allowed"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <KeyRound className="h-4 w-4 text-blue-600" />
              Role Access &amp; Sequences
            </CardTitle>
            <CardDescription>RBAC &amp; atomic numbering status</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-slate-600">
            <p>
              <span className="font-medium text-slate-800">Role:</span>{" "}
              {session.user.role.toUpperCase()} ({permissionList.length} permissions)
            </p>
            <p>
              <span className="font-medium text-slate-800">Pricing Visibility:</span>{" "}
              {pricingVisible ? "Allowed" : "Restricted (Warehouse Isolation)"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Configured Sequences:</span>{" "}
              {sequences.length} active formats
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Active Role Capabilities ({session.user.role.toUpperCase()})
          </CardTitle>
          <CardDescription>
            Permissions resolved from system defaults and company overrides.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2">
            {permissionList.map((key) => (
              <div
                key={key}
                className="flex items-start gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-mono font-medium text-slate-800">{key}</p>
                  <p className="text-slate-500">{PERMISSION_DESCRIPTIONS[key]}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

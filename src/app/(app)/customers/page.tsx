import { ShieldAlert } from "lucide-react";
import { CustomersDirectory } from "@/components/modules/customers/customers-directory";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listCustomers } from "@/services/customer.service";
import { getCompanySettings } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function CustomersPage() {
  const session = await requirePageSession();

  if (!getNavigationAccess(session).customers) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Customer Directory Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access customer financial summaries or
            billing records. Use Sales Orders &amp; Deliveries for fulfillment.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [customers, settings] = await Promise.all([
    listCustomers(supabase, session, { includeArchived: true }),
    getCompanySettings(supabase, session),
  ]);

  const canManage = hasPermission(session, "customer.manage");

  return (
    <CustomersDirectory
      customers={customers}
      canManage={canManage}
      defaultPaymentTermsDays={settings.defaultPaymentTermsDays}
      currency={session.company.defaultCurrency}
    />
  );
}

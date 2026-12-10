import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";
import { CustomerDetailView } from "@/components/modules/customers/customer-detail-view";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getCustomerDetail } from "@/services/customer.service";

export const dynamic = "force-dynamic";

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = await params;
  const session = await requirePageSession();

  if (!getNavigationAccess(session).customers) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Customer Detail Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access customer financial profiles.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  let detail;

  try {
    detail = await getCustomerDetail(supabase, session, customerId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const canManage = hasPermission(session, "customer.manage");
  return (
    <CustomerDetailView
      detail={detail}
      canManage={canManage}
      currency={session.company.defaultCurrency}
    />
  );
}

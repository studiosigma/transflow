import { ShieldAlert } from "lucide-react";
import { ReportsWorkspace } from "@/components/modules/reports/reports-workspace";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getFinancialReportsData } from "@/services/reports.service";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ dateFrom?: string; dateTo?: string }>;
}) {
  const session = await requirePageSession();
  if (!getNavigationAccess(session).reports) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Financial Reports Restricted</p>
          <p className="mt-1 text-xs">
            Financial Reports and AR Aging are available only to Admin and
            Finance accounts.
          </p>
        </div>
      </Alert>
    );
  }

  const params = await searchParams;
  const supabase = await createSupabaseServerClient();
  const data = await getFinancialReportsData(supabase, session, {
    dateFrom: params.dateFrom || undefined,
    dateTo: params.dateTo || undefined,
  });

  return (
    <ReportsWorkspace
      data={data}
      dateFrom={params.dateFrom}
      dateTo={params.dateTo}
    />
  );
}

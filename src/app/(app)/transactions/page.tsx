import { ShieldAlert } from "lucide-react";
import { TransactionsIndex } from "@/components/modules/transactions/transactions-index";
import { Alert } from "@/components/ui/alert";
import { canViewPricing } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listTransactionWorkspaceSummaries } from "@/services/transaction-workspace.service";

export const dynamic = "force-dynamic";

export default async function TransactionsPage() {
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Transaction Workspace Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access financial Transaction Workspace
            views. Use Sales Orders and Surat Jalan instead.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const summaries = await listTransactionWorkspaceSummaries(supabase, session);

  return <TransactionsIndex summaries={summaries} />;
}
